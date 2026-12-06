/*
  Seed data.

  There is deliberately nothing to insert: the question library, its tests and
  the hidden cases live in src/data.ts and src/data.server.ts, so the database
  only ever stores ids that code already knows about.

  For a local or staging project that needs something to look at, uncomment one
  block below. Replace the owner with a real auth user id first:

    select id, email from auth.users limit 1;

  Then run the insert with that id.
*/

-- insert into public.assessments (owner_id, name, role, minutes, ai_allowed, question_ids)
-- values (
--   '00000000-0000-0000-0000-000000000000',
--   'Backend challenge, staging',
--   'Senior backend engineer',
--   60,
--   true,
--   array['q-merge', 'q-rate', 'q-words']
-- );
--
-- insert into public.invites (assessment_id, email, token_hash)
-- select id, 'ada@example.com', encode(extensions.digest('local-dev-token', 'sha256'), 'hex')
-- from public.assessments
-- where name = 'Backend challenge, staging';
