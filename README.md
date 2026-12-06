# ZAW'IA: coding challenges for the builders of Morocco

A dark, teal-lit marketing site for a technical hiring product, plus a working
demo of the product itself: a candidate challenge with an in-browser editor,
tests that really run, a scripted pair assistant, and the candidate report,
question library and assessment builder a hiring team would use.

```sh
bun install
bun run dev        # http://localhost:5326 (Vite + the Worker in workerd)
bun run typecheck
bun run build      # dist/client (assets) + dist/zawia_challenges/index.js (Worker)
```

## Screens

| Route | What it is |
| --- | --- |
| `/` | Landing: stage hero (human + AI headline over the conductor photograph), customer strip, Screen/Interview/Report tabs with live product mocks (the Screen mock types a solution and runs the real tests), stats, features, developer community, testimonials, call to action |
| `/demo` | The candidate experience: pick a challenge, give a name, then solve it with a statement panel, code editor (highlighting, Tab indent, auto-indent), Run tests (Ctrl/Cmd+Enter), console output, a timer, the pair assistant, reset and submit. Code and session survive a reload |
| `/reports` | Candidates: stage tabs, search, sort, your own attempts marked "You" |
| `/reports/:id` | Candidate report: score ring, skill meters, every test (hidden ones marked), code playback with play, scrub and speed, AI prompt log, integrity signals, advance/reject, reviewer notes |
| `/library` | Question library: search and filters (type, difficulty, skill), preview drawer, add to the draft assessment, "Try it" for playable questions |
| `/assessments` | Assessment builder: name, role, time limit, assistant on/off, ordered questions; saved assessments with email invites and delete |
| `/pricing` | Plans with a monthly/annual switch, comparison table, FAQ |
| `/request-demo` | Demo request form (rejects free email domains) |
| `/signup` | Workspace sign-up |
| `/developers` | Practice challenges, the weekly leaderboard and events with RSVP |
| `/styleguide` | Every token and component in every state, rendered by the real code |
| anything else | 404 |

## Where things live

- Copy, plans, FAQ, assistant lines and image paths: `src/content.ts`. Every image goes through `IMAGES`, so swap in your own photography in `public/images/` from one place. The three images were generated for this template.
- Challenges (statement, starter code, tests, hints), the question library, sample candidates and the leaderboard: `src/data.ts`.
- Form rules and scoring shared by the page and the Worker: `src/shared/validate.ts`.
- The test runner: `src/lib/runner.ts`. Candidate code runs in a throwaway Web Worker in the browser with a 2.5 s limit; nothing executes on the server.
- The scripted assistant: `reply` in `src/components/AiPanel.tsx`. It answers from the problem's hints and refuses to write the solution.
- Server data (attempts, reviews, assessments, invites): Supabase, read through `src/lib/api.ts` and `src/lib/store.ts`. Drafts and in-progress demo code still live in localStorage under `codetrial:`; "Reset demo data" in the workspace bar clears that local state.
- Database schema: `supabase/migrations/20261204120000_init.sql`, applied once per project. See `supabase/README.md`.
- Tokens (colours, radii, shadows, motion, syntax colours): `src/styles.css`. Components: `src/components/`. Landing sections: `src/sections/`. Pages: `src/pages/`.

## Worker routes

All in `src/worker/index.ts`, backed by Supabase through `src/worker/db.ts` with the
service role key. Each validates its input and answers JSON. Without
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` every data route answers
`503 {"error":"The database is not configured."}`.

| Route | Body | Answers |
| --- | --- | --- |
| `GET /api/health` | | `{ ok: true, database: 'supabase' }` or 503 |
| `GET /api/stats` | | `{ attempts, builders, assessments, questions }` |
| `GET /api/attempts` | | `{ attempts: [...] }`, newest first, each with its review |
| `GET /api/attempts/:id` | | one attempt, or 404 |
| `POST /api/attempts` | `{ candidate, problemId, code, durationSec, runs, ai, integrity, snapshots, inviteToken? }` | 201 with `{ id, score, passed, total, submittedAt }`, 422 for an unknown challenge or bad fields |
| `POST /api/reviews` | `{ id, status, notes }` | 200 `{ ok: true }`, upserts by attempt |
| `GET /api/assessments` | | `{ assessments: [...] }` with `invited` from the `assessments_with_invites` view |
| `POST /api/assessments` | `{ name, role, minutes, aiAllowed, questionIds, invited[] }` | 201 with the saved assessment; invites are hashed and inserted |
| `DELETE /api/assessments/:id` | | 200 `{ ok: true }`; invites and reviews cascade |
| `POST /api/invites` | `{ assessment, assessmentId, emails[] }` | 200 with the count, 404 for an unknown assessment, 422 for a bad address or more than 25 |
| `POST /api/demo-request` | `{ name, email, company, size, message }` | 200 or 422 |
| `POST /api/signup` | `{ name, email, company, password, terms }` | 201 or 422 |
| `POST /api/subscribe` | `{ email }` | 200 or 422 |
| anything else under `/api/` | | 404 JSON |

A body that is not a JSON object gets 400. `POST /api/attempts` accepts an
optional invite token from `/demo?invite=<token>`; the Worker hashes it, links
the attempt to that invite's assessment and marks the invite `submitted`.

Scores are computed on the server (`runTests` against the hidden cases); the
browser's own test results are not trusted.

### Environment

| Name | Where | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | Worker | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Worker only | Bypasses RLS; never expose it to the client |
| `SUPABASE_ANON_KEY` | Worker | Only to resolve an optional `Authorization: Bearer` for owner/reviewer ids |

Locally copy `.dev.vars.example` to `.dev.vars`. On Cloudflare these are Worker
secrets (`wrangler secret put`, or Sites → Secrets).

## Making it real

- Send the generated invite token through your email provider and add a link builder; today `/api/invites` stores only its hash and returns the count.
- Add sign-in so `assessments.owner_id` and `reviews.reviewer_id` are populated and the owner-only RLS policies apply to direct Supabase access.
- Replace `reply` in the assistant with a model call that is told never to write the solution.
- Swap `/api/signup` for Sign in with Freebuff.

## Deploy with Freebuff Sites

`deploy.json` already points at the build output. After `bun run build`, deploy it with the `sites_deploy` tool from this directory.
