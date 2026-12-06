/*
  ZAW'IA hardening migration: organisations, sessions, invite lifecycle,
  server-authoritative attempts, abuse controls, audit, retention and the
  transactional RPCs the Worker calls.

  Additive on purpose: 20261204120000_init.sql stays as delivered. Every object
  is created if not exists, so the file is safe to re-run.

  The Worker writes with the service role for candidate-facing routes and with
  the signed-in user's JWT for owner routes, so the policies below are enforced
  for everything an account can read or change.
*/

set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Plans
-- ---------------------------------------------------------------------------

create table if not exists public.plans (
  id text primary key,
  name text not null,
  max_assessments integer not null check (max_assessments > 0),
  max_seats integer not null check (max_seats > 0),
  retention_days integer not null check (retention_days >= 7),
  price_monthly integer
);

insert into public.plans (id, name, max_assessments, max_seats, retention_days, price_monthly)
values
  ('starter', 'Starter', 5, 3, 180, 0),
  ('team', 'Team', 100, 25, 365, 99),
  ('enterprise', 'Enterprise', 1000, 250, 1095, null)
on conflict (id) do update set
  name = excluded.name,
  max_assessments = excluded.max_assessments,
  max_seats = excluded.max_seats,
  retention_days = excluded.retention_days,
  price_monthly = excluded.price_monthly;

-- ---------------------------------------------------------------------------
-- Organisations and memberships
-- ---------------------------------------------------------------------------

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  plan text not null default 'starter' references public.plans (id) on update cascade,
  seat_limit integer not null default 3 check (seat_limit between 1 and 500),
  retention_days integer not null default 180 check (retention_days between 7 and 3650),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_organizations_updated_at on public.organizations;
create trigger set_organizations_updated_at
  before update on public.organizations
  for each row execute function public.set_updated_at();

create table if not exists public.memberships (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'reviewer')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create index if not exists memberships_user_idx on public.memberships (user_id);

-- A pending seat invitation. Accepted rows become memberships.
create table if not exists public.member_invites (
  id text primary key default ('mi-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  org_id uuid not null references public.organizations (id) on delete cascade,
  email citext not null check (char_length(email::text) between 3 and 254),
  role text not null default 'reviewer' check (role in ('owner', 'reviewer')),
  token_hash text not null unique check (char_length(token_hash) >= 32),
  invited_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, email)
);

-- ---------------------------------------------------------------------------
-- Sessions: the browser holds an opaque id; Supabase tokens stay server-side
-- ---------------------------------------------------------------------------

create table if not exists public.sessions (
  id text primary key, -- sha256 of the cookie value
  user_id uuid not null references auth.users (id) on delete cascade,
  access_token text not null,
  refresh_token text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);

create index if not exists sessions_user_idx on public.sessions (user_id);
create index if not exists sessions_expiry_idx on public.sessions (expires_at);

-- ---------------------------------------------------------------------------
-- Leads, subscribers, outbox, audit, rate limits, analytics
-- ---------------------------------------------------------------------------

create table if not exists public.leads (
  id text primary key default ('ld-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  kind text not null default 'demo' check (kind in ('demo', 'upgrade', 'contact')),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  email citext not null check (char_length(email::text) between 3 and 254),
  company text not null default '',
  size text not null default '',
  message text not null default '' check (char_length(message) <= 2000),
  plan text,
  created_at timestamptz not null default now()
);

create table if not exists public.subscribers (
  email citext primary key check (char_length(email::text) between 3 and 254),
  source text not null default 'footer',
  created_at timestamptz not null default now()
);

create table if not exists public.email_outbox (
  id text primary key default ('em-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  to_email citext not null,
  subject text not null check (char_length(subject) <= 200),
  body text not null check (char_length(body) <= 20000),
  kind text not null check (kind in ('invite', 'reminder', 'team', 'decision', 'lead')),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists email_outbox_status_idx on public.email_outbox (status, created_at);

create table if not exists public.audit_log (
  id bigserial primary key,
  org_id uuid references public.organizations (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) between 2 and 80),
  target text,
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists audit_log_org_idx on public.audit_log (org_id, created_at desc);

create table if not exists public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  count integer not null default 1 check (count >= 0)
);

-- First-party, cookieless page views: path and referrer host only.
create table if not exists public.events (
  id bigserial primary key,
  org_id uuid references public.organizations (id) on delete cascade,
  path text not null check (char_length(path) <= 300),
  referrer_host text not null default '' check (char_length(referrer_host) <= 120),
  created_at timestamptz not null default now()
);

create index if not exists events_created_idx on public.events (created_at desc);

-- ---------------------------------------------------------------------------
-- Assessment ownership
-- ---------------------------------------------------------------------------

alter table public.assessments add column if not exists org_id uuid references public.organizations (id) on delete cascade;
alter table public.assessments add column if not exists created_by uuid references auth.users (id) on delete set null;

create index if not exists assessments_org_idx on public.assessments (org_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Invite lifecycle
-- ---------------------------------------------------------------------------

alter table public.invites add column if not exists started_at timestamptz;
alter table public.invites add column if not exists submitted_at timestamptz;
alter table public.invites add column if not exists last_sent_at timestamptz default now();
alter table public.invites add column if not exists reminder_count integer not null default 0;
alter table public.invites add column if not exists revoked_at timestamptz;

-- ---------------------------------------------------------------------------
-- Attempts: server-authoritative session, kinds, consent, candidate access
-- ---------------------------------------------------------------------------

alter table public.attempts add column if not exists org_id uuid references public.organizations (id) on delete cascade;
alter table public.attempts add column if not exists question_id text;
alter table public.attempts add column if not exists kind text not null default 'coding' check (kind in ('coding', 'mcq', 'written'));
alter table public.attempts add column if not exists answer jsonb;
alter table public.attempts add column if not exists started_at timestamptz;
alter table public.attempts add column if not exists client_duration_sec integer check (client_duration_sec is null or client_duration_sec between 0 and 21600);
alter table public.attempts add column if not exists consent_at timestamptz;
alter table public.attempts add column if not exists consent_version text;
alter table public.attempts add column if not exists view_token_hash text unique;
alter table public.attempts add column if not exists flags jsonb not null default '[]'::jsonb check (jsonb_typeof(flags) = 'array');
alter table public.attempts add column if not exists assessment_role text not null default '';

create index if not exists attempts_invite_idx on public.attempts (invite_id);
create unique index if not exists attempts_one_per_invite on public.attempts (invite_id) where invite_id is not null;

-- ---------------------------------------------------------------------------
-- Authored questions
-- ---------------------------------------------------------------------------

create table if not exists public.questions (
  id text primary key default ('q-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  org_id uuid references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('coding', 'mcq', 'written')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  type text not null default 'Coding',
  skill text not null default 'General',
  difficulty text not null default 'Medium' check (difficulty in ('Easy', 'Medium', 'Hard')),
  minutes integer not null default 20 check (minutes between 5 and 180),
  summary text not null default '' check (char_length(summary) <= 600),
  prompt text not null default '' check (char_length(prompt) <= 6000),
  starter text not null default '' check (char_length(starter) <= 20000),
  fn_name text not null default '',
  choices jsonb not null default '[]'::jsonb check (jsonb_typeof(choices) = 'array'),
  answer_index integer check (answer_index is null or answer_index between 0 and 9),
  rubric text not null default '' check (char_length(rubric) <= 2000),
  languages text[] not null default '{}',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists questions_org_idx on public.questions (org_id, created_at desc);

create table if not exists public.question_tests (
  id text not null,
  question_id text not null references public.questions (id) on delete cascade,
  label text not null check (char_length(label) <= 200),
  args jsonb not null default '[]'::jsonb check (jsonb_typeof(args) = 'array'),
  expected jsonb,
  hidden boolean not null default false,
  position integer not null default 0,
  primary key (question_id, id)
);

drop trigger if exists set_questions_updated_at on public.questions;
create trigger set_questions_updated_at
  before update on public.questions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Ownership helpers and RLS
-- ---------------------------------------------------------------------------

create or replace function public.is_org_member(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_org_owner(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target and m.user_id = auth.uid() and m.role = 'owner'
  );
$$;

revoke all on function public.is_org_member(uuid) from public;
revoke all on function public.is_org_owner(uuid) from public;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.is_org_owner(uuid) to authenticated;

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.member_invites enable row level security;
alter table public.sessions enable row level security;
alter table public.leads enable row level security;
alter table public.subscribers enable row level security;
alter table public.email_outbox enable row level security;
alter table public.audit_log enable row level security;
alter table public.rate_limits enable row level security;
alter table public.events enable row level security;
alter table public.questions enable row level security;
alter table public.question_tests enable row level security;

drop policy if exists "organizations: member read" on public.organizations;
create policy "organizations: member read" on public.organizations
  for select to authenticated
  using (public.is_org_member(id));

drop policy if exists "organizations: owner update" on public.organizations;
create policy "organizations: owner update" on public.organizations
  for update to authenticated
  using (public.is_org_owner(id))
  with check (public.is_org_owner(id));

drop policy if exists "memberships: member read" on public.memberships;
create policy "memberships: member read" on public.memberships
  for select to authenticated
  using (public.is_org_member(org_id));

drop policy if exists "memberships: owner write" on public.memberships;
create policy "memberships: owner write" on public.memberships
  for all to authenticated
  using (public.is_org_owner(org_id))
  with check (public.is_org_owner(org_id));

drop policy if exists "member invites: owner all" on public.member_invites;
create policy "member invites: owner all" on public.member_invites
  for all to authenticated
  using (public.is_org_owner(org_id))
  with check (public.is_org_owner(org_id));

drop policy if exists "assessments: org member read" on public.assessments;
create policy "assessments: org member read" on public.assessments
  for select to authenticated
  using (org_id is not null and public.is_org_member(org_id));

drop policy if exists "assessments: org owner write" on public.assessments;
create policy "assessments: org owner write" on public.assessments
  for all to authenticated
  using (org_id is not null and public.is_org_owner(org_id))
  with check (org_id is not null and public.is_org_owner(org_id));

drop policy if exists "invites: org member read" on public.invites;
create policy "invites: org member read" on public.invites
  for select to authenticated
  using (exists (select 1 from public.assessments a where a.id = assessment_id and a.org_id is not null and public.is_org_member(a.org_id)));

drop policy if exists "invites: org owner write" on public.invites;
create policy "invites: org owner write" on public.invites
  for all to authenticated
  using (exists (select 1 from public.assessments a where a.id = assessment_id and a.org_id is not null and public.is_org_owner(a.org_id)))
  with check (exists (select 1 from public.assessments a where a.id = assessment_id and a.org_id is not null and public.is_org_owner(a.org_id)));

drop policy if exists "profiles: org member read" on public.profiles;
create policy "profiles: org member read" on public.profiles
  for select to authenticated
  using (
    exists (
      select 1 from public.memberships m
      where m.user_id = profiles.id and public.is_org_member(m.org_id)
    )
  );

drop policy if exists "attempts: org member read" on public.attempts;
create policy "attempts: org member read" on public.attempts
  for select to authenticated
  using (org_id is not null and public.is_org_member(org_id));

drop policy if exists "attempts: org owner delete" on public.attempts;
create policy "attempts: org owner delete" on public.attempts
  for delete to authenticated
  using (org_id is not null and public.is_org_owner(org_id));

drop policy if exists "reviews: org member" on public.reviews;
create policy "reviews: org member" on public.reviews
  for all to authenticated
  using (exists (select 1 from public.attempts a where a.id = attempt_id and a.org_id is not null and public.is_org_member(a.org_id)))
  with check (exists (select 1 from public.attempts a where a.id = attempt_id and a.org_id is not null and public.is_org_member(a.org_id)));

drop policy if exists "audit: owner read" on public.audit_log;
create policy "audit: owner read" on public.audit_log
  for select to authenticated
  using (org_id is not null and public.is_org_owner(org_id));

drop policy if exists "questions: read" on public.questions;
create policy "questions: read" on public.questions
  for select to authenticated
  using (org_id is null or public.is_org_member(org_id));

drop policy if exists "questions: org owner write" on public.questions;
create policy "questions: org owner write" on public.questions
  for all to authenticated
  using (org_id is not null and public.is_org_owner(org_id))
  with check (org_id is not null and public.is_org_owner(org_id));

drop policy if exists "question tests: read" on public.question_tests;
create policy "question tests: read" on public.question_tests
  for select to authenticated
  using (exists (select 1 from public.questions q where q.id = question_id and (q.org_id is null or public.is_org_member(q.org_id))));

drop policy if exists "question tests: org owner write" on public.question_tests;
create policy "question tests: org owner write" on public.question_tests
  for all to authenticated
  using (exists (select 1 from public.questions q where q.id = question_id and q.org_id is not null and public.is_org_owner(q.org_id)))
  with check (exists (select 1 from public.questions q where q.id = question_id and q.org_id is not null and public.is_org_owner(q.org_id)));

-- sessions, rate_limits, leads, subscribers, outbox and events have no
-- authenticated policies on purpose: the Worker is their only writer/reader and
-- uses the service role. Nothing in the browser can select them.

-- ---------------------------------------------------------------------------
-- create_workspace: user, organisation and owner seat in one transaction
-- ---------------------------------------------------------------------------

create or replace function public.create_workspace(p_user uuid, p_full_name text, p_company text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid;
  v_plan public.plans;
begin
  if p_user is null then
    raise exception 'workspace_user_required';
  end if;

  if exists (select 1 from public.memberships where user_id = p_user) then
    select org_id into v_org from public.memberships where user_id = p_user order by created_at limit 1;
  else
    select * into v_plan from public.plans where id = 'starter';
    insert into public.organizations (name, plan, seat_limit, retention_days)
    values (coalesce(nullif(btrim(p_company), ''), 'My workspace'), 'starter', v_plan.max_seats, v_plan.retention_days)
    returning id into v_org;

    insert into public.memberships (org_id, user_id, role) values (v_org, p_user, 'owner');
  end if;

  insert into public.profiles (id, full_name)
  values (p_user, nullif(btrim(p_full_name), ''))
  on conflict (id) do update set full_name = coalesce(excluded.full_name, public.profiles.full_name);

  return jsonb_build_object('org_id', v_org);
end;
$$;

revoke all on function public.create_workspace(uuid, text, text) from public;
grant execute on function public.create_workspace(uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- create_assessment: assessment and invites, or neither
-- ---------------------------------------------------------------------------

create or replace function public.create_assessment(
  p_org uuid,
  p_actor uuid,
  p_name text,
  p_role text,
  p_minutes integer,
  p_ai_allowed boolean,
  p_questions text[],
  p_emails text[] default '{}',
  p_hashes text[] default '{}'
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text;
  v_plan public.plans;
  v_used integer;
  i integer;
begin
  if p_org is null or p_actor is null then
    raise exception 'assessment_owner_required';
  end if;
  if not exists (select 1 from public.memberships where org_id = p_org and user_id = p_actor) then
    raise exception 'assessment_forbidden';
  end if;

  select p.* into v_plan from public.organizations o join public.plans p on p.id = o.plan where o.id = p_org;
  select count(*) into v_used from public.assessments where org_id = p_org;
  if v_used >= v_plan.max_assessments then
    raise exception 'plan_limit_assessments';
  end if;

  if char_length(btrim(p_name)) < 2 then raise exception 'assessment_name'; end if;
  if coalesce(array_length(p_emails, 1), 0) <> coalesce(array_length(p_hashes, 1), 0) then
    raise exception 'invite_mismatch';
  end if;

  insert into public.assessments (org_id, created_by, owner_id, name, role, minutes, ai_allowed, question_ids)
  values (p_org, p_actor, p_actor, btrim(p_name), coalesce(p_role, ''), p_minutes, p_ai_allowed, coalesce(p_questions, '{}'))
  returning id into v_id;

  for i in 1 .. coalesce(array_length(p_emails, 1), 0) loop
    insert into public.invites (assessment_id, email, token_hash, status, last_sent_at)
    values (v_id, p_emails[i]::extensions.citext, p_hashes[i], 'sent', now());
  end loop;

  return v_id;
end;
$$;

revoke all on function public.create_assessment(uuid, uuid, text, text, integer, boolean, text[], text[], text[]) from public;
grant execute on function public.create_assessment(uuid, uuid, text, text, integer, boolean, text[], text[], text[]) to service_role;

-- ---------------------------------------------------------------------------
-- replace_invites: re-invite updates the row in place, keeping its id so an
-- older link still points at the same invitation.
-- ---------------------------------------------------------------------------

create or replace function public.replace_invites(p_assessment text, p_emails text[], p_hashes text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  i integer;
  v_id text;
  v_rows jsonb := '[]'::jsonb;
begin
  if coalesce(array_length(p_emails, 1), 0) <> coalesce(array_length(p_hashes, 1), 0) then
    raise exception 'invite_mismatch';
  end if;

  for i in 1 .. coalesce(array_length(p_emails, 1), 0) loop
    insert into public.invites (assessment_id, email, token_hash, status, last_sent_at)
    values (p_assessment, p_emails[i]::extensions.citext, p_hashes[i], 'sent', now())
    on conflict (assessment_id, email) do update set
      token_hash = excluded.token_hash,
      status = 'sent',
      expires_at = now() + interval '14 days',
      revoked_at = null,
      last_sent_at = now()
    returning id into v_id;
    v_rows := v_rows || jsonb_build_object('id', v_id, 'email', p_emails[i]);
  end loop;

  return v_rows;
end;
$$;

revoke all on function public.replace_invites(text, text[], text[]) from public;
grant execute on function public.replace_invites(text, text[], text[]) to service_role;

-- ---------------------------------------------------------------------------
-- open_invite: the candidate's entry point. Records opened/started and returns
-- the assessment rules plus the server start time.
-- ---------------------------------------------------------------------------

create or replace function public.open_invite(p_hash text, p_consent boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.invites;
  v_assessment public.assessments;
begin
  select * into v_invite from public.invites where token_hash = p_hash;
  if not found then raise exception 'invite_invalid'; end if;
  if v_invite.revoked_at is not null then raise exception 'invite_revoked'; end if;
  if v_invite.expires_at <= now() then
    update public.invites set status = 'expired' where id = v_invite.id;
    raise exception 'invite_expired';
  end if;
  if v_invite.status = 'submitted' then raise exception 'invite_submitted'; end if;

  select * into v_assessment from public.assessments where id = v_invite.assessment_id;

  if p_consent and v_invite.started_at is null then
    update public.invites
    set status = 'started', started_at = now(),
        last_sent_at = coalesce(last_sent_at, now())
    where id = v_invite.id
    returning * into v_invite;
  elsif v_invite.status = 'sent' then
    update public.invites set status = 'opened' where id = v_invite.id returning * into v_invite;
  end if;

  return jsonb_build_object(
    'invite_id', v_invite.id,
    'email', v_invite.email,
    'status', v_invite.status,
    'expires_at', v_invite.expires_at,
    'started_at', v_invite.started_at,
    'assessment', jsonb_build_object(
      'id', v_assessment.id,
      'name', v_assessment.name,
      'role', v_assessment.role,
      'minutes', v_assessment.minutes,
      'ai_allowed', v_assessment.ai_allowed,
      'question_ids', v_assessment.question_ids
    )
  );
end;
$$;

revoke all on function public.open_invite(text, boolean) from public;
grant execute on function public.open_invite(text, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- submit_attempt: one row, one invite, server duration, rules enforced
-- ---------------------------------------------------------------------------

create or replace function public.submit_attempt(p_invite_hash text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.invites;
  v_assessment public.assessments;
  v_attempt text;
  v_duration integer;
  v_flags jsonb;
  v_started timestamptz;
  v_total integer := coalesce((p_payload ->> 'total')::int, 0);
  v_score integer := coalesce((p_payload ->> 'score')::int, 0);
  v_client_duration integer := coalesce((p_payload ->> 'client_duration_sec')::int, 0);
  v_kind text := coalesce(p_payload ->> 'kind', 'coding');
begin
  select * into v_invite from public.invites where token_hash = p_invite_hash for update;
  if not found then raise exception 'invite_invalid'; end if;
  if v_invite.revoked_at is not null then raise exception 'invite_revoked'; end if;
  if v_invite.expires_at <= now() and v_invite.started_at is null then raise exception 'invite_expired'; end if;
  if v_invite.status = 'submitted' or exists (select 1 from public.attempts where invite_id = v_invite.id) then
    raise exception 'invite_submitted';
  end if;
  if v_invite.started_at is null then raise exception 'invite_not_started'; end if;
  if lower(coalesce(p_payload ->> 'candidate_email', '')) <> lower(v_invite.email::text) then
    raise exception 'invite_email';
  end if;

  select * into v_assessment from public.assessments where id = v_invite.assessment_id;

  if not coalesce((p_payload ->> 'question_id') = any(v_assessment.question_ids), false) then
    raise exception 'assessment_question';
  end if;
  if jsonb_array_length(coalesce(p_payload -> 'ai', '[]'::jsonb)) > 0 and not v_assessment.ai_allowed then
    raise exception 'ai_not_allowed';
  end if;
  if v_kind not in ('coding', 'mcq', 'written') then raise exception 'attempt_kind'; end if;
  if v_total < 1 then raise exception 'attempt_total'; end if;
  if v_score < 0 or v_score > 100 then raise exception 'attempt_score'; end if;

  v_started := v_invite.started_at;
  v_duration := least(
    greatest(0, extract(epoch from (now() - v_started))::int),
    v_assessment.minutes * 60 + 60
  );

  v_flags := coalesce(p_payload -> 'flags', '[]'::jsonb);
  if extract(epoch from (now() - v_started))::int > v_assessment.minutes * 60 + 60 then
    v_flags := v_flags || '["over_time"]'::jsonb;
  end if;
  if abs(v_client_duration - v_duration) > 120 then
    v_flags := v_flags || '["duration_mismatch"]'::jsonb;
  end if;
  if v_assessment.ai_allowed and coalesce((p_payload ->> 'ai_used')::boolean, false)
     and v_client_duration > 0 and abs(v_client_duration - v_duration) > 120 then
    v_flags := v_flags || '["duration_mismatch"]'::jsonb;
  end if;

  insert into public.attempts (
    assessment_id, invite_id, org_id, question_id, kind, problem_id,
    candidate_name, candidate_email, code, answer, passed, total, score,
    duration_sec, client_duration_sec, started_at, submitted_at,
    runs, ai_prompts, pastes, pasted_chars, tab_switches,
    ai, integrity, snapshots, consent_at, consent_version, view_token_hash,
    assessment_role, flags
  ) values (
    v_invite.assessment_id, v_invite.id, v_assessment.org_id,
    p_payload ->> 'question_id', v_kind,
    coalesce(nullif(p_payload ->> 'problem_id', ''), p_payload ->> 'question_id'),
    p_payload ->> 'candidate_name', p_payload ->> 'candidate_email',
    coalesce(p_payload ->> 'code', ''), p_payload -> 'answer',
    coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p_payload -> 'passed', '[]'::jsonb)) as x), '{}'),
    v_total, v_score, v_duration, v_client_duration, v_started, now(),
    coalesce((p_payload ->> 'runs')::int, 0),
    coalesce(jsonb_array_length(coalesce(p_payload -> 'ai', '[]'::jsonb)), 0),
    coalesce((p_payload -> 'integrity' ->> 'pastes')::int, 0),
    coalesce((p_payload -> 'integrity' ->> 'pastedChars')::int, 0),
    coalesce((p_payload -> 'integrity' ->> 'tabSwitches')::int, 0),
    coalesce(p_payload -> 'ai', '[]'::jsonb),
    coalesce(p_payload -> 'integrity', '{}'::jsonb),
    coalesce(p_payload -> 'snapshots', '[]'::jsonb),
    now(), p_payload ->> 'consent_version', p_payload ->> 'view_token_hash',
    coalesce(v_assessment.role, ''), v_flags
  ) returning id into v_attempt;

  update public.invites set status = 'submitted', submitted_at = now() where id = v_invite.id;

  return jsonb_build_object(
    'id', v_attempt,
    'duration_sec', v_duration,
    'submitted_at', now(),
    'flags', v_flags
  );
end;
$$;

revoke all on function public.submit_attempt(text, jsonb) from public;
grant execute on function public.submit_attempt(text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- rate_limit_hit: fixed-window counter; returns the remaining allowance, or 0
-- when the key is over its limit.
-- ---------------------------------------------------------------------------

create or replace function public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into public.rate_limits (key, window_start, count)
  values (left(p_key, 200), now(), 1)
  on conflict (key) do update set
    count = case
      when public.rate_limits.window_start < now() - make_interval(secs => p_window_seconds) then 1
      else public.rate_limits.count + 1
    end,
    window_start = case
      when public.rate_limits.window_start < now() - make_interval(secs => p_window_seconds) then now()
      else public.rate_limits.window_start
    end
  returning count into v_count;

  if v_count > p_limit then
    return 0;
  end if;
  return p_limit - v_count;
end;
$$;

revoke all on function public.rate_limit_hit(text, integer, integer) from public;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- purge_expired: retention and housekeeping
-- ---------------------------------------------------------------------------

create or replace function public.purge_expired(p_org uuid default null, p_dry boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_retention integer;
  v_attempts integer := 0;
  v_invites integer := 0;
  v_sessions integer := 0;
  v_limits integer := 0;
  v_events integer := 0;
begin
  select retention_days into v_retention from public.organizations where id = p_org;
  v_retention := coalesce(v_retention, 365);

  select count(*) into v_attempts from public.attempts
  where submitted_at < now() - make_interval(days => v_retention)
    and (p_org is null or org_id = p_org);

  select count(*) into v_invites from public.invites
  where expires_at < now() - interval '30 days'
    and (p_org is null or assessment_id in (select id from public.assessments where org_id = p_org));

  select count(*) into v_sessions from public.sessions where expires_at < now() - interval '1 day';

  select count(*) into v_limits from public.rate_limits where window_start < now() - interval '1 day';

  select count(*) into v_events from public.events where created_at < now() - interval '120 days';

  if not p_dry then
    delete from public.attempts
    where submitted_at < now() - make_interval(days => v_retention)
      and (p_org is null or org_id = p_org);
    delete from public.invites
    where expires_at < now() - interval '30 days'
      and (p_org is null or assessment_id in (select id from public.assessments where org_id = p_org));
    delete from public.sessions where expires_at < now() - interval '1 day';
    delete from public.rate_limits where window_start < now() - interval '1 day';
    delete from public.events where created_at < now() - interval '120 days';
  end if;

  return jsonb_build_object(
    'dry_run', p_dry,
    'attempts', v_attempts,
    'invites', v_invites,
    'sessions', v_sessions,
    'rate_limits', v_limits,
    'events', v_events
  );
end;
$$;

revoke all on function public.purge_expired(uuid, boolean) from public;
grant execute on function public.purge_expired(uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------

drop view if exists public.assessments_with_invites;
create view public.assessments_with_invites
with (security_invoker = true)
as
select
  a.id,
  a.owner_id,
  a.org_id,
  a.created_by,
  a.name,
  a.role,
  a.minutes,
  a.ai_allowed,
  a.question_ids,
  coalesce(
    array_agg(i.email::text order by i.created_at) filter (where i.id is not null),
    '{}'::text[]
  ) as invited,
  a.created_at,
  a.updated_at
from public.assessments a
left join public.invites i on i.assessment_id = a.id
group by a.id;

create or replace view public.assessment_stats
with (security_invoker = true)
as
select
  a.id,
  a.org_id,
  a.name,
  a.created_at,
  (select count(*)::int from public.invites i where i.assessment_id = a.id and i.revoked_at is null) as invited,
  (select count(*)::int from public.invites i where i.assessment_id = a.id and i.status in ('opened', 'started', 'submitted')) as opened,
  (select count(*)::int from public.invites i where i.assessment_id = a.id and i.status in ('started', 'submitted')) as started,
  (select count(*)::int from public.invites i where i.assessment_id = a.id and i.status = 'submitted') as submitted,
  (select count(*)::int from public.attempts t where t.assessment_id = a.id) as attempts,
  (select coalesce(round(avg(t.score))::int, 0) from public.attempts t where t.assessment_id = a.id) as avg_score,
  (select coalesce(round(100.0 * count(*) filter (where t.score >= 60) / nullif(count(*), 0))::int, 0) from public.attempts t where t.assessment_id = a.id) as pass_rate
from public.assessments a;

create or replace view public.org_usage
with (security_invoker = true)
as
select
  o.id as org_id,
  o.plan,
  o.seat_limit,
  o.retention_days,
  (select count(*)::int from public.memberships m where m.org_id = o.id) as seats,
  (select count(*)::int from public.assessments a where a.org_id = o.id) as assessments,
  (select count(*)::int from public.attempts t where t.org_id = o.id) as attempts,
  (select p.max_assessments from public.plans p where p.id = o.plan) as max_assessments,
  (select p.max_seats from public.plans p where p.id = o.plan) as max_seats
from public.organizations o;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.organizations to authenticated;
grant select, insert, update, delete on public.memberships to authenticated;
grant select, insert, update, delete on public.member_invites to authenticated;
grant select on public.audit_log to authenticated;
grant select, insert, update, delete on public.questions to authenticated;
grant select, insert, update, delete on public.question_tests to authenticated;
grant select on public.assessment_stats to authenticated;
grant select on public.org_usage to authenticated;
grant select on public.assessments_with_invites to authenticated;
grant select on public.plans to anon, authenticated;

-- service_role owns the Worker's writes; restate the grants so a fresh project
-- behaves the same.
grant usage on schema public to service_role;
grant all on public.organizations, public.memberships, public.member_invites, public.sessions,
  public.leads, public.subscribers, public.email_outbox, public.audit_log, public.rate_limits,
  public.events, public.questions, public.question_tests, public.plans,
  public.assessments, public.invites, public.attempts, public.reviews, public.profiles
  to service_role;
grant select on public.assessments_with_invites, public.attempt_stats, public.assessment_stats, public.org_usage to service_role;
