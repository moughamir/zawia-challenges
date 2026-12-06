/*
  Live smoke test: runs against a deployed Worker and a real Supabase project.
  It only reads (plus one deliberate 401 probe), so it is safe on production.

  Usage:
    bun scripts/verify-live.mjs https://your-app.example

  Environment it reports on (all optional, but each one unlocks a check):
    SUPABASE_URL, SUPABASE_ANON_KEY     to confirm the project answers
    SUPABASE_SERVICE_ROLE_KEY           to confirm the migrations are applied
*/
const base = (process.argv[2] || process.env.APP_URL || '').replace(/\/$/, '')
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

if (!base) {
  console.error('Usage: bun scripts/verify-live.mjs https://your-app.example')
  process.exit(2)
}

async function get(path, init) {
  const res = await fetch(`${base}${path}`, init)
  let body = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  return { res, body }
}

try {
  const health = await get('/api/health')
  check('health answers 200', health.res.status === 200, `status=${health.res.status}`)
  check('health reports a configured database', health.body?.database === 'supabase' && health.body?.ok === true, JSON.stringify(health.body))

  const stats = await get('/api/stats')
  check('public stats answer', stats.res.status === 200 && typeof stats.body?.attempts === 'number', `status=${stats.res.status}`)

  const me = await get('/api/auth/me')
  check('session probe answers signed out without data', me.res.status === 200 && me.body?.user === null, `status=${me.res.status}`)
  const anonymousTeam = await get('/api/team')
  check('team routes reject anonymous requests', anonymousTeam.res.status === 401, `status=${anonymousTeam.res.status}`)

  const oversized = await fetch(`${base}/api/assistant`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ x: 'x'.repeat(600 * 1024) }),
  })
  check('body size cap rejects oversized payloads', oversized.status === 413, `status=${oversized.status}`)

  const foreignOrigin = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' })
  check('cross-origin mutation is refused with 403', foreignOrigin.status === 403, `status=${foreignOrigin.status}`)

  const crossSite = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' }, body: '{}' })
  check('cross-site fetch is refused with 403', crossSite.status === 403, `status=${crossSite.status}`)

  if (process.env.SUPABASE_URL) {
    const res = await fetch(`${process.env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/settings`, {
      headers: process.env.SUPABASE_ANON_KEY ? { apikey: process.env.SUPABASE_ANON_KEY } : {},
    })
    check('Supabase auth endpoint reachable', res.ok, `status=${res.status}`)
  } else {
    console.log('SKIP  Supabase auth endpoint (set SUPABASE_URL / SUPABASE_ANON_KEY)')
  }

  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const res = await fetch(`${process.env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/plans?select=id&limit=1`, {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
    })
    check('migrations are applied (plans table readable)', res.ok, `status=${res.status}`)
  } else {
    console.log('SKIP  migration check (set SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)')
  }
} catch (error) {
  console.error(`\nRequest failed: ${error.message}`)
  process.exit(1)
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} live checks passed`)
if (failed.length) {
  console.error('FAILED: ' + failed.map((f) => f.name).join('; '))
  process.exit(1)
}
