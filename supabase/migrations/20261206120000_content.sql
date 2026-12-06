/*
  Content migration: everything an authored question needs to be shown in more
  than one language, reviewer rubric scoring for written answers, and the
  analytics views the owner console reads.

  Additive, like the hardening migration.
*/

set search_path = public, extensions;

-- Localised copy for authored questions. Built-in questions carry their
-- translations in src/data.ts, next to the English text.
alter table public.questions add column if not exists title_fr text not null default '';
alter table public.questions add column if not exists title_ar text not null default '';
alter table public.questions add column if not exists summary_fr text not null default '';
alter table public.questions add column if not exists summary_ar text not null default '';
alter table public.questions add column if not exists prompt_fr text not null default '';
alter table public.questions add column if not exists prompt_ar text not null default '';

alter table public.questions drop constraint if exists questions_title_fr_len;
alter table public.questions add constraint questions_title_fr_len check (char_length(title_fr) <= 200);
alter table public.questions drop constraint if exists questions_title_ar_len;
alter table public.questions add constraint questions_title_ar_len check (char_length(title_ar) <= 200);
alter table public.questions drop constraint if exists questions_summary_fr_len;
alter table public.questions add constraint questions_summary_fr_len check (char_length(summary_fr) <= 800);
alter table public.questions drop constraint if exists questions_summary_ar_len;
alter table public.questions add constraint questions_summary_ar_len check (char_length(summary_ar) <= 800);
alter table public.questions drop constraint if exists questions_prompt_fr_len;
alter table public.questions add constraint questions_prompt_fr_len check (char_length(prompt_fr) <= 6000);
alter table public.questions drop constraint if exists questions_prompt_ar_len;
alter table public.questions add constraint questions_prompt_ar_len check (char_length(prompt_ar) <= 6000);

-- Non-coding attempts carry no code; the original check demanded at least one
-- character, which is right for coding only.
alter table public.attempts drop constraint if exists attempts_code_check;
alter table public.attempts add constraint attempts_code_check check (
  (kind = 'coding' and char_length(code) between 1 and 20000)
  or (kind <> 'coding' and char_length(code) <= 20000)
);

-- Written answers are scored by a reviewer against the question's rubric.
alter table public.reviews add column if not exists rubric jsonb not null default '{}'::jsonb
  check (jsonb_typeof(rubric) = 'object');
alter table public.reviews add column if not exists score integer check (score is null or score between 0 and 100);
alter table public.reviews add column if not exists decided_at timestamptz;

-- When a reviewer scores a written attempt, keep the attempt's score in step.
create or replace function public.sync_attempt_score()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.score is not null then
    update public.attempts set score = new.score where id = new.attempt_id;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_attempt_score on public.reviews;
create trigger sync_attempt_score
  after insert or update of score on public.reviews
  for each row execute function public.sync_attempt_score();

-- Score distribution per assessment, for the analytics panel.
create or replace view public.assessment_score_buckets
with (security_invoker = true)
as
select
  a.id as assessment_id,
  count(t.id) filter (where t.score < 40)::int as bucket_0_39,
  count(t.id) filter (where t.score >= 40 and t.score < 60)::int as bucket_40_59,
  count(t.id) filter (where t.score >= 60 and t.score < 80)::int as bucket_60_79,
  count(t.id) filter (where t.score >= 80)::int as bucket_80_100
from public.assessments a
left join public.attempts t on t.assessment_id = a.id
group by a.id;

-- Daily first-party page views, grouped by path. No visitor identifiers.
create or replace view public.events_daily
with (security_invoker = true)
as
select
  date_trunc('day', created_at)::date as day,
  path,
  count(*)::int as views
from public.events
group by 1, 2;

grant select on public.assessment_score_buckets to authenticated, service_role;
grant select on public.events_daily to authenticated, service_role;
grant execute on function public.sync_attempt_score() to service_role;
