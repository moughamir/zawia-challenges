# Supabase schema

The Postgres schema for ZAW'IA's challenge data. It is the only definition of
the tables: the Worker (`src/worker/index.ts`, `src/worker/db.ts`) talks to it
through `@supabase/supabase-js` with the service role key and creates no tables
itself.

The tables keep the old D1 column names where the API depends on them, with
real column types, foreign keys, ownership and row level security added. The
old D1 database and its `.wrangler` state are left in place but unreferenced.

## Apply it

**Supabase SQL editor** (no tooling needed)

1. Open the project → SQL Editor → New query.
2. Paste `migrations/20261204120000_init.sql` and run it.
3. Re-running is safe: extensions, tables, indexes, functions, triggers and
   policies are all created idempotently.

**Supabase CLI** (once a project is linked)

```bash
npx supabase link --project-ref <project-ref>
npx supabase db push
```

`supabase db reset` also runs `seed.sql`; it is intentionally empty because the
question catalogue lives in code.

## Environment variables the app will need

| Name | Where | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | Worker + build | Project URL, e.g. `https://xxxx.supabase.co` |
| `SUPABASE_ANON_KEY` | Worker + browser | Public key, protected by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | Worker only | Bypasses RLS. Never import it in `src/` client code, never put it in a `VITE_` variable, never log it. |

On Cloudflare these become Worker secrets (`wrangler secret put` / Sites →
Secrets). Keep them out of the repository. Locally, copy `.dev.vars.example` to
`.dev.vars` (gitignored).

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are required: without them every
data route answers `503 {"error":"The database is not configured."}` and
`/api/health` reports the same. `SUPABASE_ANON_KEY` is only used to verify an
optional `Authorization: Bearer <access token>` on writes, which records
`assessments.owner_id` / `reviews.reviewer_id`; no route requires a session yet.

Apply the migration before starting the app; a project with the old D1 data
starts empty because there was nothing to migrate.

## D1 → Supabase mapping

| D1 (current) | Postgres | Change |
| --- | --- | --- |
| `attempts.id TEXT` | `text` | Unchanged, default generates `a-xxxxxxxx` |
| `attempts.passed TEXT` (JSON) | `passed text[]` | Real array |
| `attempts.ai_json TEXT` | `ai jsonb` | Real JSON |
| `attempts.integrity_json TEXT` | `integrity jsonb` | Real JSON, object check |
| `attempts.snapshots_json TEXT` | `snapshots jsonb` | Real JSON, array check |
| `attempts.duration_sec`, `runs`, counts | `integer` | Unchanged, with non-negative checks |
| — | `attempts.assessment_id`, `invite_id` | New: joins invite → attempt → report |
| `assessments.ai_allowed INTEGER` | `boolean` | Real boolean |
| `assessments.question_ids TEXT` (JSON) | `question_ids text[]` | Real array |
| `assessments.invited TEXT` (JSON) | — | Removed: derived by the `assessments_with_invites` view |
| — | `assessments.owner_id` | New: `auth.users` owner |
| `invites.token TEXT` | `token_hash text` | Raw token is never stored |
| `invites.assessment_id` (no FK) | FK | `on delete cascade` |
| `reviews.attempt_id` (no FK) | FK | `on delete cascade` |
| `*_at TEXT` | `timestamptz` | Real timestamps |

`problem_id` is validated by format (`^[a-z0-9][a-z0-9-]{1,48}$`), not against a
list, so adding a challenge in `data.ts` never needs a migration. Rows whose
`problem_id` no longer exists in code are filtered out by the app the same way
the D1 version did.

## Invite tokens

Store only the hash. When issuing an invite, generate the token, keep it for the
link, and store:

```sql
select encode(digest('raw-token-value', 'sha256'), 'hex');
```

The Worker computes the same value with WebCrypto (`crypto.subtle.digest`) and
stores only that, so the database never holds a usable secret. Lookup is
`where token_hash = <sha256 of the token from the link>`. The demo page accepts
`/demo?invite=<token>`; a submission carrying a valid, unexpired token is linked
to the invite's assessment and flips the invite to `submitted`.

## Row level security

| Table | `authenticated` | `anon` | service role |
| --- | --- | --- | --- |
| `profiles` | own row only | none | all |
| `assessments` | owner only | none | all |
| `invites` | owner of the parent assessment | none | all |
| `attempts` | read via the owning assessment | none | all (insert included) |
| `reviews` | read/write via the owning assessment | none | all |

Builders do not sign in: they submit through the Worker, which uses the service
role. That is the only path that writes `attempts`, so there is no anonymous
insert policy.

`owns_assessment(text)` is `security definer` with a fixed `search_path`,
executable by `authenticated` only, and is used by the invite, attempt and
review policies.

## Generated types

Once the project is linked:

```bash
npx supabase gen types typescript --linked > src/lib/database.types.ts
```

Keep that file out of client code until the Worker is actually switched over.

## Verification

`bun scripts/check-schema.mjs` loads the migration into an in-process Postgres
(PGlite, a dev dependency; no Docker, CLI or linked project) and runs 36
checks: the tables, triggers, views, every constraint rejection, both cascade
paths and the RLS policies under three different viewers. It stubs only what
Supabase itself provides — the `auth` schema, `auth.users`, `auth.uid()`, and
the `anon`/`authenticated` roles — and uses the real `citext`/`pgcrypto`.

Run these in the SQL editor after applying the migration:

```sql
-- Five tables, two views
select table_name, table_type
from information_schema.tables
where table_schema = 'public'
order by table_type, table_name;

-- Every table has RLS on
select relname, relrowsecurity
from pg_class
where relnamespace = 'public'::regnamespace and relkind = 'r'
order by relname;

-- Policies exist
select tablename, policyname, cmd
from pg_policies
where schemaname = 'public'
order by tablename, policyname;

-- The invite array view returns what the assessments page expects
select id, name, invited from public.assessments_with_invites limit 5;
```

Insert/select round-trip as the service role:

```sql
insert into public.assessments (owner_id, name, question_ids)
values (null, 'Schema check', array['q-merge'])
returning id, name, created_at;

insert into public.attempts (assessment_id, problem_id, candidate_name, candidate_email, code, passed, total, score)
select id, 'merge-windows', 'Schema Check', 'schema@example.com', 'function mergeWindows(w){return w}', array['t1'], 6, 17
from public.assessments where name = 'Schema check'
returning id, score, submitted_at;

insert into public.reviews (attempt_id, status, notes)
select id, 'Completed', 'schema check' from public.attempts where candidate_name = 'Schema Check'
returning attempt_id, status;

delete from public.assessments where name = 'Schema check';
```

The final delete cascades to invites and, through `attempts.assessment_id`, sets
the attempt's `assessment_id` to null while the review survives on its own
attempt. Delete the test attempt explicitly if you ran this on a real project.
