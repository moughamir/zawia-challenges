# ZAW'IA: coding challenges for the builders of Morocco

A dark, teal-lit marketing site for a technical hiring product, plus the product
itself: workspaces with sign-in, assessments with real invite links, a candidate
challenge that runs tests in a sandbox and in the browser, a pair assistant, and
the reports, question library and team management a hiring team would use.

```sh
bun install
bun run dev        # http://localhost:5326 (Vite + the Worker in workerd)
bun run typecheck
bun test           # validator unit tests
bun run build      # dist/client (assets) + dist/zawia_challenges/index.js (Worker)
```

## Screens

| Route | What it is |
| --- | --- |
| `/` | Landing: stage hero, customer strip, Screen/Interview/Report tabs with live product mocks (the Screen mock types a solution and runs the real tests), stats, features, community, testimonials, call to action |
| `/demo` | The candidate experience: `/demo?invite=<token>` loads the invited assessment, asks for consent, then runs one of three modes — coding (editor, Run tests, real results, timer, assistant), multiple choice, or a written answer. Autosaves locally, submits once, shows the report link |
| `/login`, `/signup`, `/forgot`, `/reset` | Supabase-backed accounts. Signup creates a workspace and an owner seat |
| `/reports` | Candidate reports for the workspace: stage tabs, search, sort, pagination, sample data toggle, CSV export |
| `/reports/:id` | Full report: score ring, skill meters, tests (hidden ones marked), code playback, assistant log, integrity signals and flags, rubric score, advance/reject, anonymise, delete, print |
| `/library` | Question library: built-ins plus authored questions, filters, preview, authoring (coding with tests, MCQ, written with rubric) |
| `/assessments` | Assessments: funnel stats, builder, invite manager (resend, remind, revoke, copy link), CSV export |
| `/team` | Seats and roles (owner/reviewer), invitations, remove member |
| `/pricing` | Plans from the database, monthly/annual switch, upgrade request (a lead, no card charge) |
| `/request-demo`, `/developers`, `/styleguide` | Lead form, practice/community, design tokens |

## Architecture

- **Worker** (`src/worker/index.ts`, Hono) owns every API route, validates input,
  enforces caps, sessions, roles and rate limits. It serves the built assets
  through `env.ASSETS`.
- **Postgres (Supabase)** is the only store: accounts, sessions, organisations,
  memberships, assessments, invites, attempts, reviews, questions, plans, leads,
  email outbox, audit log and rate limits. Migrations live in `supabase/`.
- **Rules live in the database too.** `create_workspace`, `create_assessment`,
  `replace_invites`, `open_invite`, `submit_attempt`, `rate_limit_hit` and
  `purge_expired` are `security definer` RPCs granted only to `service_role`,
  so plan limits, invite binding and one-submission-per-invite hold even if the
  Worker has a bug.
- **Client** is React + Vite (`src/`). `src/lib/api.ts` is the typed API client,
  `src/lib/auth.tsx` the session provider and route guard, `src/lib/theme.tsx`
  the light/dark switch.

### Sessions

Sign-in calls Supabase Auth server-side, then stores an opaque 256-bit token in
an httpOnly `zawia_session` cookie. Only its SHA-256 hash is stored in
`sessions`; the Supabase access and refresh tokens stay server-side and the
access token is refreshed shortly before it expires. Owner routes act as the
signed-in user (anon key + user JWT) so RLS applies; candidate routes use the
service role and a single-use invite token.

### Invites

An invite link carries a random token. The database stores only its hash and the
link is returned to the builder once (shown in the UI and emailed when Resend is
configured). Re-inviting the same address rotates the token, which kills the old
link. Resend/remind rotates it again and keeps the invite id. Submissions must
match the invite's email, use one of the assessment's questions, and are limited
to one per invite; the server derives the duration from `invites.started_at`.

### Assistant

`POST /api/assistant` needs a valid invite whose assessment allows the assistant
and is rate limited per invite. With `ASSISTANT_API_KEY` it calls an
OpenAI-compatible chat endpoint and refuses to write a full solution; without a
key it answers from a deterministic scripted fallback. Every turn is logged in
`assistant_messages` and shown on the report.

## Worker routes

| Route | Access | Notes |
| --- | --- | --- |
| `GET /api/health` | public | database configured? |
| `GET /api/stats` | public | attempts, builders, assessments, questions |
| `POST /api/auth/signup` | public | creates the Supabase user, profile, workspace, session; sends a confirmation email when configured |
| `POST /api/auth/login` | public | rate limited by email and IP |
| `POST /api/auth/logout` | session | revokes the session row and the cookie |
| `GET /api/auth/me` | session | profile, organisation, plan usage |
| `POST /api/auth/password/forgot` | public | always 200; queues the reset email |
| `POST /api/auth/password/reset` | token | sets the password from a recovery access token |
| `GET /api/team`, `POST /api/team/invite`, `DELETE /api/team/:userId`, `POST /api/auth/team/accept` | owner/session | seats limited by the plan |
| `GET /api/audit` | owner | last 200 events |
| `GET/POST /api/assessments`, `DELETE /api/assessments/:id` | session | assessment limit from the plan |
| `GET /api/assessments/:id/invites`, `POST /api/invites`, `POST /api/invites/:id/{resend,remind,revoke}` | session | invite links returned once |
| `POST /api/invites/open` | invite token | marks opened/started and returns the public assessment |
| `POST /api/attempts` | invite token (or public demo) | server-scored, one per invite |
| `GET /api/attempts`, `GET /api/attempts/:id`, `DELETE /api/attempts/:id`, `POST /api/attempts/:id/anonymise` | session | owner/reviewer; `?token=` reads one report |
| `POST /api/reviews` | session | decision, notes, rubric score |
| `GET/POST/PATCH/DELETE /api/questions…` | session | author and manage workspace questions |
| `POST /api/assistant` | invite token | `ai_allowed` + rate limit |
| `GET /api/analytics`, `GET /api/exports/attempts.csv`, `GET /api/exports/assessments/:id.csv` | session | dashboard and exports |
| `POST /api/leads/upgrade`, `POST /api/demo-request`, `POST /api/subscribe`, `POST /api/events` | public | rate limited |
| `POST /api/admin/retention` | `RETENTION_TOKEN` | dry run unless `?dry=0` |

Every JSON route caps the body at 512 KB, enforced while streaming so an
unstated or understated `content-length` is still refused, and each field has a
limit in `src/shared/validate.ts`. Mutations must come from the app's own origin
(`Origin`, else `Sec-Fetch-Site`); a request carrying neither comes from a
script, not a browser, and has no cookie to forge. CSV exports defuse
spreadsheet formulas in candidate-supplied values. Rate limits are counted in
Postgres and fail open if the RPC errors.

## Environment

Copy `.dev.vars.example` to `.dev.vars` for local work. On Cloudflare these are
Worker secrets; none belong in the client bundle.

| Name | Required | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | yes | project URL |
| `SUPABASE_ANON_KEY` | yes | public key, used with the user's JWT so RLS applies |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | server only; never expose it |
| `RESEND_API_KEY`, `RESEND_FROM` | no | without them email is queued in `email_outbox` and links are shown in the UI |
| `ASSISTANT_API_KEY`, `ASSISTANT_MODEL`, `ASSISTANT_URL` | no | OpenAI-compatible endpoint; scripted fallback without them |
| `RETENTION_TOKEN` | no | protects the retention route |
| `APP_ORIGIN` | recommended | canonical origin in emails and invite links |

Without the Supabase variables every data route answers
`503 {"error":"The database is not configured."}`.

## Verification

```sh
bun scripts/check-schema.mjs     # schema, constraints, triggers, views, RLS
bun scripts/check-hardening.mjs  # orgs, RPC rules, invite lifecycle, limits, retention
bun test                         # route guards, origin gate, body cap, validators
bun run typecheck
bun run build
```

Both harnesses load the real migrations into PGlite and stub only what Supabase
provides (`auth.users`, `auth.uid()`, the `anon`/`authenticated`/`service_role`
roles). `bun test` mounts the real Hono app with no credentials, so the 401s,
the origin gate and the 512 KB cap are proven without a live project. For a deployed instance, `bun scripts/verify-live.mjs https://…` checks
health, auth rejection, the body cap and the migration state.

Live Supabase, Resend delivery, model replies and payments cannot be proven by
these scripts; they need real credentials.

## Database

Apply `supabase/migrations/*.sql` in filename order, once per project (SQL
editor or `npx supabase db push`). The later files are safe to re-run; the init
file narrows nothing but also should not be replayed after the others. See
`supabase/README.md` for the schema, the RPCs, the RLS model and the migration
history.

## Deploy with Freebuff Sites

`deploy.json` already points at the build output. After `bun run build`, deploy
it with the `sites_deploy` tool from this directory, then set the environment
variables above as Secrets.
