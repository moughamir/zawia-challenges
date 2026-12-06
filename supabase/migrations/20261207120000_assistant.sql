/*
  Server-side assistant log.

  The browser still records the turns it shows, but every reply the Worker
  produces is logged here first, so a report can be checked against what the
  server actually said. Rows go away with their invite.
*/

set search_path = public, extensions;

create table if not exists public.assistant_messages (
  id bigserial primary key,
  invite_id text references public.invites (id) on delete cascade,
  question_id text,
  question text not null check (char_length(question) <= 4000),
  answer text not null check (char_length(answer) <= 12000),
  model text not null default 'scripted',
  created_at timestamptz not null default now()
);

create index if not exists assistant_messages_invite_idx on public.assistant_messages (invite_id, created_at);

alter table public.assistant_messages enable row level security;

drop policy if exists "assistant messages: org read" on public.assistant_messages;
create policy "assistant messages: org read" on public.assistant_messages
  for select to authenticated
  using (
    exists (
      select 1
      from public.invites i
      join public.assessments a on a.id = i.assessment_id
      where i.id = invite_id and a.org_id is not null and public.is_org_member(a.org_id)
    )
  );

grant select on public.assistant_messages to authenticated;
grant all on public.assistant_messages to service_role;
