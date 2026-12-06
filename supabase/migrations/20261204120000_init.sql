/*
  ZAW'IA challenge database, first Supabase (Postgres) schema.

  Mirrors the four D1 tables currently created in src/worker/index.ts and adds
  the pieces D1 never had: ownership by an auth user, foreign keys, real
  column types (text[] / jsonb / timestamptz / boolean) and row level security.

  Ids keep the existing prefixed text shape (a-…, as-…, inv-…) because routes
  such as /reports/:id and every share link already use them. The defaults
  generate the same shape on the server.

  Questions and their tests stay in src/data.ts / src/data.server.ts; this
  schema only stores their ids.

  Apply with the Supabase SQL editor or `supabase db push`. The script is
  written to be safe to re-run: extensions, tables, indexes, functions,
  triggers and policies are all created idempotently.
*/

create schema if not exists extensions;

create extension if not exists citext with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- Resolve citext / gen_random_uuid() for the rest of this script.
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public;

-- Guard for assessments.question_ids. The ids themselves live in src/data.ts;
-- this only rejects rows that could never match a question there.
create or replace function public.valid_question_ids(ids text[])
returns boolean
language sql
immutable
as $$
  select coalesce(bool_and(q ~ '^q-[a-z0-9]+(-[a-z0-9]+)*$'), true)
  from unnest(ids) as q;
$$;

-- Left executable by PUBLIC on purpose: the assessments check constraint calls
-- it, and a revoked EXECUTE would make inserts fail for ordinary roles.

-- ---------------------------------------------------------------------------
-- profiles: one row per auth user
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (full_name is null or char_length(full_name) <= 120),
  email citext,
  created_at timestamptz not null default now()
);

-- Keep a profile in step with a new sign-up. SECURITY DEFINER because the
-- trigger runs as the auth schema owner.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    nullif(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), ''),
    new.email
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- assessments: a challenge a team sends to builders
-- ---------------------------------------------------------------------------

create table if not exists public.assessments (
  id text primary key default ('as-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  owner_id uuid references auth.users (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  role text not null default '',
  minutes integer not null default 60 check (minutes between 5 and 480),
  ai_allowed boolean not null default true,
  question_ids text[] not null default '{}' check (public.valid_question_ids(question_ids)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_assessments_updated_at on public.assessments;
create trigger set_assessments_updated_at
  before update on public.assessments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- invites: one row per builder email sent for an assessment
-- ---------------------------------------------------------------------------

create table if not exists public.invites (
  id text primary key default ('inv-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  assessment_id text not null references public.assessments (id) on delete cascade,
  -- citext makes uniqueness and equality case-insensitive; stored case is kept
  -- as given (the Worker sends lowercase). Only the length is constrained.
  email citext not null check (char_length(email::text) between 3 and 254),
  -- The raw token is only ever handed out at creation; lookups hash it with
  -- sha256 (encode(digest(token, 'sha256'), 'hex') in SQL, WebCrypto in the Worker).
  token_hash text not null unique check (char_length(token_hash) >= 32),
  status text not null default 'sent' check (status in ('sent', 'opened', 'started', 'submitted', 'expired')),
  expires_at timestamptz not null default now() + interval '14 days',
  created_at timestamptz not null default now(),
  unique (assessment_id, email)
);

-- ---------------------------------------------------------------------------
-- attempts: one submitted solution, scored by the server
-- ---------------------------------------------------------------------------

create table if not exists public.attempts (
  id text primary key default ('a-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  assessment_id text references public.assessments (id) on delete set null,
  invite_id text references public.invites (id) on delete set null,
  problem_id text not null check (problem_id ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
  candidate_name text not null check (char_length(btrim(candidate_name)) between 2 and 80),
  candidate_email citext not null check (char_length(candidate_email::text) between 3 and 254),
  code text not null check (char_length(code) between 1 and 20000),
  passed text[] not null default '{}',
  total integer not null check (total > 0),
  score integer not null check (score between 0 and 100),
  duration_sec integer not null default 0 check (duration_sec between 0 and 21600),
  runs integer not null default 0 check (runs >= 0),
  ai_prompts integer not null default 0 check (ai_prompts >= 0),
  pastes integer not null default 0 check (pastes >= 0),
  pasted_chars integer not null default 0 check (pasted_chars >= 0),
  tab_switches integer not null default 0 check (tab_switches >= 0),
  ai jsonb not null default '[]'::jsonb check (jsonb_typeof(ai) = 'array'),
  integrity jsonb not null default '{}'::jsonb check (jsonb_typeof(integrity) = 'object'),
  snapshots jsonb not null default '[]'::jsonb check (jsonb_typeof(snapshots) = 'array'),
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- reviews: the hiring decision on one attempt
-- ---------------------------------------------------------------------------

create table if not exists public.reviews (
  attempt_id text primary key references public.attempts (id) on delete cascade,
  status text check (status is null or status in ('Advanced', 'Rejected', 'Completed')),
  notes text check (notes is null or char_length(notes) <= 5000),
  reviewer_id uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

drop trigger if exists set_reviews_updated_at on public.reviews;
create trigger set_reviews_updated_at
  before update on public.reviews
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists attempts_submitted_at_idx on public.attempts (submitted_at desc);
create index if not exists attempts_assessment_idx on public.attempts (assessment_id, submitted_at desc);
create index if not exists attempts_candidate_email_idx on public.attempts (candidate_email);
create index if not exists assessments_owner_idx on public.assessments (owner_id, created_at desc);
create index if not exists invites_assessment_idx on public.invites (assessment_id);
create index if not exists invites_token_hash_idx on public.invites (token_hash);
create index if not exists reviews_status_idx on public.reviews (status);

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------

-- The assessments page expects `invited: string[]`. That array now comes from
-- the invites table instead of a duplicated JSON column.
create or replace view public.assessments_with_invites
with (security_invoker = true)
as
select
  a.id,
  a.owner_id,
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

-- What GET /api/stats needs. Questions are counted in code, not here.
create or replace view public.attempt_stats
with (security_invoker = true)
as
select
  (select count(*)::int from public.attempts) as attempts,
  (select count(distinct candidate_email)::int from public.attempts) as builders,
  (select count(*)::int from public.assessments) as assessments;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

-- True when the caller owns the assessment. SECURITY DEFINER so policies on
-- attempts/reviews/invites can look at assessments without recursing into
-- assessments' own RLS.
create or replace function public.owns_assessment(target text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.assessments a
    where a.id = target
      and a.owner_id = auth.uid()
  );
$$;

revoke all on function public.owns_assessment(text) from public;
grant execute on function public.owns_assessment(text) to authenticated;

alter table public.profiles enable row level security;
alter table public.assessments enable row level security;
alter table public.invites enable row level security;
alter table public.attempts enable row level security;
alter table public.reviews enable row level security;

-- profiles: a user sees and edits only their own row.
drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists "profiles: insert own" on public.profiles;
create policy "profiles: insert own" on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()));

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- assessments: the owner can read, create, change and delete their own.
drop policy if exists "assessments: owner all" on public.assessments;
create policy "assessments: owner all" on public.assessments
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- invites: anybody who owns the parent assessment.
drop policy if exists "invites: owner all" on public.invites;
create policy "invites: owner all" on public.invites
  for all to authenticated
  using (public.owns_assessment(assessment_id))
  with check (public.owns_assessment(assessment_id));

-- attempts: read-only through the owning assessment. Builders submit through
-- the Worker, which uses the service role; there is no anonymous insert policy.
drop policy if exists "attempts: owner read" on public.attempts;
create policy "attempts: owner read" on public.attempts
  for select to authenticated
  using (assessment_id is not null and public.owns_assessment(assessment_id));

-- reviews: read and write through the attempt's assessment.
drop policy if exists "reviews: owner read" on public.reviews;
create policy "reviews: owner read" on public.reviews
  for select to authenticated
  using (
    exists (
      select 1 from public.attempts a
      where a.id = attempt_id
        and a.assessment_id is not null
        and public.owns_assessment(a.assessment_id)
    )
  );

drop policy if exists "reviews: owner insert" on public.reviews;
create policy "reviews: owner insert" on public.reviews
  for insert to authenticated
  with check (
    exists (
      select 1 from public.attempts a
      where a.id = attempt_id
        and a.assessment_id is not null
        and public.owns_assessment(a.assessment_id)
    )
  );

drop policy if exists "reviews: owner update" on public.reviews;
create policy "reviews: owner update" on public.reviews
  for update to authenticated
  using (
    exists (
      select 1 from public.attempts a
      where a.id = attempt_id
        and a.assessment_id is not null
        and public.owns_assessment(a.assessment_id)
    )
  )
  with check (
    exists (
      select 1 from public.attempts a
      where a.id = attempt_id
        and a.assessment_id is not null
        and public.owns_assessment(a.assessment_id)
    )
  );

-- ---------------------------------------------------------------------------
-- Privileges: RLS is the gate, not the grants. These match Supabase's defaults
-- but are restated so a fresh project behaves the same.
-- ---------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.assessments to authenticated;
grant select, insert, update, delete on public.invites to authenticated;
grant select on public.attempts to authenticated;
grant select, insert, update on public.reviews to authenticated;
grant select on public.assessments_with_invites to authenticated;
grant select on public.attempt_stats to anon, authenticated;
