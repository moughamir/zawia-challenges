# Supabase schema

Postgres is the only store. The Worker talks to it through
`@supabase/supabase-js` (`src/worker/db.ts`): owner routes use the anon key plus
the signed-in user's JWT so RLS applies, candidate routes use the service role.

## Migrations

Apply in filename order, once per project:

| File | What it adds |
| --- | --- |
| `20261204120000_init.sql` | the original tables: profiles, assessments, invites, attempts, reviews, triggers, views and RLS |
| `20261205120000_hardening.sql` | organisations, memberships, member invites, sessions, leads, subscribers, email outbox, audit log, rate limits, events, authored questions + tests, plans; new columns on assessments/invites/attempts; the transactional RPCs; widened views; org-based RLS |
| `20261206120000_content.sql` | i18n columns on questions, the non-coding code check, review score + rubric and the score-sync trigger, score-bucket and daily-event views |
| `20261207120000_assistant.sql` | `assistant_messages` and its RLS |

The init file is applied once and is not meant to be replayed after the later
files widen its views. The three later files are idempotent, so re-running them
in the SQL editor is safe.

**SQL editor**: paste each file in order and run it.
**CLI**: `npx supabase link --project-ref <ref> && npx supabase db push`.

## RPCs

All are `security definer`, `search_path` fixed, and granted to `service_role`
only. Keeping the rules here means a Worker bug cannot bypass them.

| Function | Guarantees |
| --- | --- |
| `create_workspace(user, name, org)` | one organisation + owner seat per user, idempotent, applies the starter plan |
| `create_assessment(org, user, …)` | enforces the plan's assessment limit and inserts the assessment with its invites in one transaction |
| `replace_invites(assessment, emails, hashes)` | upserts by email, rotates the token, keeps the invite id, returns the rows |
| `open_invite(hash, consent)` | validates the token and expiry, marks opened, stamps `started_at` once on consent, returns the public assessment |
| `submit_attempt(hash, payload)` | validates the invite, email binding, question membership and `ai_allowed`, derives the server duration, refuses a second submission, stores the attempt and marks the invite submitted |
| `rate_limit_hit(key, limit, seconds)` | atomic counter with a fixed window |
| `purge_expired(org, dry_run)` | deletes attempts past the organisation's retention window |

## Invite tokens

Only the SHA-256 hash is stored. The raw token exists in the link shown once to
the builder and in the email. Re-inviting, resending or reminding rotates it, so
an old link stops working; the invite id and its history stay.

## Row level security

| Table | `authenticated` | `anon` | service role |
| --- | --- | --- | --- |
| `profiles` | own row + members of your organisations | none | all |
| `organizations`, `org_usage` | members | none | all |
| `memberships` | members of the same organisation | none | all |
| `member_invites` | owners | none | all |
| `assessments` | organisation members | none | all |
| `invites`, `attempts`, `reviews` | via the owning assessment | none | all |
| `questions`, `question_tests` | own organisation (built-ins live in code) | none | all |
| `audit_log` | owners | none | all |
| `sessions`, `rate_limits` | no grant at all | none | all |
| `plans` | readable price list | readable | all |
| `leads`, `subscribers`, `email_outbox`, `events`, `assistant_messages` | owners (assistant messages via the report) | none | all |

`sessions` and `rate_limits` have RLS on and no privileges for client roles, so
even a leaked anon key cannot read session hashes or limits.

## Verification

```sh
bun scripts/check-schema.mjs     # 36 checks: objects, constraints, triggers, cascades, RLS
bun scripts/check-hardening.mjs  # 43 checks: orgs, RPCs, invite lifecycle, limits, retention
```

Both load every migration into PGlite (a dev dependency; no Docker or linked
project) and stub only `auth.users`, `auth.uid()` and the three Supabase roles;
`citext` and `pgcrypto` are the real extensions.

On a deployed project:

```sql
select tablename, policyname, cmd from pg_policies where schemaname = 'public' order by 1, 2;
select id, name from public.plans order by price_monthly;
select id, org_id, invited, submitted, attempts from public.assessment_stats limit 5;
```

Regenerate types when the schema changes:

```bash
npx supabase gen types typescript --linked > src/lib/database.types.ts
```
