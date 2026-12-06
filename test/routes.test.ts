import { describe, expect, test } from 'bun:test'

import { MAX_BODY_BYTES } from '../src/worker/http'
import app, { csv } from '../src/worker/index'

/*
  Route-level tests against the real Hono app, with no Supabase project and no
  network. Everything here is decided before the Worker needs credentials:
  the origin gate, the body cap, the auth guard and the public payload shape.
  The app is exercised exactly as the Worker mounts it, so a route added
  without a guard fails here rather than in production.
*/

const env = { ASSETS: { fetch: async () => new Response('asset') } } as never

const call = (path: string, init: RequestInit = {}) => app.request(path, init, env)

async function json(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>
}

const jsonPost = (path: string, body: string, headers: Record<string, string> = {}) =>
  call(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body })

const FOREIGN = 'https://evil.example'

describe('anonymous requests', () => {
  const routes: [string, RequestInit][] = [
    ['/api/team', { method: 'GET' }],
    ['/api/team/invite', { method: 'POST' }],
    ['/api/team/u-1', { method: 'DELETE' }],
    ['/api/audit', { method: 'GET' }],
    ['/api/assessments', { method: 'GET' }],
    ['/api/assessments', { method: 'POST' }],
    ['/api/assessments/a-1', { method: 'DELETE' }],
    ['/api/assessments/a-1/invites', { method: 'GET' }],
    ['/api/invites', { method: 'POST' }],
    ['/api/invites/i-1/resend', { method: 'POST' }],
    ['/api/invites/i-1/remind', { method: 'POST' }],
    ['/api/invites/i-1/revoke', { method: 'POST' }],
    ['/api/attempts', { method: 'GET' }],
    ['/api/attempts/a-1', { method: 'GET' }],
    ['/api/attempts/a-1', { method: 'DELETE' }],
    ['/api/attempts/a-1/anonymise', { method: 'POST' }],
    ['/api/reviews', { method: 'POST' }],
    ['/api/questions', { method: 'GET' }],
    ['/api/questions', { method: 'POST' }],
    ['/api/questions/q-1', { method: 'PATCH' }],
    ['/api/questions/q-1', { method: 'DELETE' }],
    ['/api/questions/q-1/manage', { method: 'GET' }],
    ['/api/analytics', { method: 'GET' }],
    ['/api/exports/attempts.csv', { method: 'GET' }],
    ['/api/exports/assessments/a-1.csv', { method: 'GET' }],
    ['/api/leads/upgrade', { method: 'POST' }],
    ['/api/auth/team/accept', { method: 'POST' }],
  ]

  for (const [path, init] of routes) {
    test(`${init.method} ${path} answers 401, never data`, async () => {
      const res = await call(path, init)
      expect(res.status).toBe(401)
      expect(typeof (await json(res)).error).toBe('string')
    })
  }

  test('session probe is safe to call signed out', async () => {
    const res = await call('/api/auth/me')
    expect(res.status).toBe(200)
    expect(await json(res)).toEqual({ user: null })
  })

  test('health and stats never pretend a database is configured', async () => {
    for (const path of ['/api/health', '/api/stats']) {
      const res = await call(path)
      expect(res.status).toBe(503)
      expect(typeof (await json(res)).error).toBe('string')
    }
  })

  test('a public question hides the key and hidden cases', async () => {
    const res = await call('/api/questions/q-merge')
    expect(res.status).toBe(200)
    const question = (await json(res)).question as Record<string, unknown>
    expect(question.id).toBe('q-merge')
    // The answer key never crosses to the browser.
    expect('answerIndex' in question).toBe(false)
    const tests = question.tests as { hidden: boolean; args?: unknown; expected?: unknown }[]
    for (const t of tests.filter((t) => t.hidden)) {
      expect(t.args).toBeUndefined()
      expect(t.expected).toBeUndefined()
    }
  })

  test('unknown API paths are 404, not the asset fallback', async () => {
    const res = await call('/api/does-not-exist')
    expect(res.status).toBe(404)
  })
})

describe('cross-origin mutations', () => {
  test('refuses a foreign Origin before auth or validation', async () => {
    const res = await jsonPost('/api/auth/login', '{}', { origin: FOREIGN })
    expect(res.status).toBe(403)
    expect((await json(res)).error).toBe('That request came from another site.')
  })

  test('refuses a foreign Origin even for an owner route', async () => {
    const res = await call('/api/team/u-1', { method: 'DELETE', headers: { origin: FOREIGN } })
    expect(res.status).toBe(403)
  })

  test('refuses an opaque (null) Origin', async () => {
    const res = await jsonPost('/api/auth/login', '{}', { origin: 'null' })
    expect(res.status).toBe(403)
  })

  test('refuses a cross-site Sec-Fetch-Site with no Origin header', async () => {
    const res = await jsonPost('/api/auth/login', '{}', { 'sec-fetch-site': 'cross-site' })
    expect(res.status).toBe(403)
  })

  test('allows the request origin through the gate', async () => {
    const res = await jsonPost('/api/auth/login', '{}', { origin: 'http://localhost', 'sec-fetch-site': 'same-origin' })
    expect(res.status).not.toBe(403)
    // Empty credentials reach the validator, which is where they should die.
    expect(res.status).toBe(422)
  })

  test('lets a same-origin script (no Origin, no Sec-Fetch-Site) through', async () => {
    const res = await jsonPost('/api/auth/login', '{}')
    expect(res.status).toBe(422)
  })

  test('does not block reads from another site', async () => {
    const res = await call('/api/health', { headers: { origin: FOREIGN } })
    expect(res.status).toBe(503)
  })
})

describe('body cap', () => {
  test('refuses an oversized declared body', async () => {
    const res = await jsonPost('/api/attempts', 'x'.repeat(MAX_BODY_BYTES + 1024))
    expect(res.status).toBe(413)
    expect((await json(res)).error).toContain('too large')
  })

  test('refuses an oversized streamed body with no content-length', async () => {
    let sent = 0
    const total = MAX_BODY_BYTES + 4096
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= total) {
          controller.close()
          return
        }
        const size = Math.min(64 * 1024, total - sent)
        controller.enqueue(new Uint8Array(size).fill(120))
        sent += size
      },
    })
    const res = await call('/api/attempts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: stream,
      duplex: 'half',
    } as RequestInit)
    expect(res.status).toBe(413)
    expect((await json(res)).error).toContain('too large')
  })

  test('a normal body reaches the validator', async () => {
    const res = await jsonPost('/api/attempts', '{}')
    expect(res.status).toBe(422)
    expect(Object.keys((await json(res)).fields as Record<string, string>).length).toBeGreaterThan(0)
  })

  test('malformed and non-object JSON are 400', async () => {
    for (const body of ['not json', 'null', '[]']) {
      const res = await jsonPost('/api/assistant', body)
      expect(res.status).toBe(400)
    }
  })
})

describe('cache headers', () => {
  const personalized: [string, RequestInit][] = [
    ['/api/team', { method: 'GET' }],
    ['/api/assessments', { method: 'GET' }],
    ['/api/assessments/a-1/invites', { method: 'GET' }],
    ['/api/attempts', { method: 'GET' }],
    ['/api/attempts/a-1', { method: 'GET' }],
    ['/api/analytics', { method: 'GET' }],
    ['/api/audit', { method: 'GET' }],
    ['/api/exports/attempts.csv', { method: 'GET' }],
    ['/api/exports/assessments/a-1.csv', { method: 'GET' }],
  ]

  for (const [path, init] of personalized) {
    test(`${path} is private and uncacheable`, async () => {
      const res = await call(path, init)
      // Signed out these are 401s; the header must not depend on success.
      expect(res.status).toBe(401)
      expect(res.headers.get('cache-control')).toBe('private, no-store')
    })
  }

  test('the session probe is uncacheable whether or not there is a session', async () => {
    const res = await call('/api/auth/me')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  test('a token-addressed report is uncacheable', async () => {
    const res = await call('/api/attempts/a-1?token=abc')
    expect(res.status).toBe(503)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
  })

  test('public responses keep their normal caching', async () => {
    for (const path of ['/api/health', '/api/questions/q-merge']) {
      expect((await call(path)).headers.get('cache-control')).toBeNull()
    }
  })
})

describe('retention endpoint', () => {
  const withToken = { ...(env as object), RETENTION_TOKEN: 'cron-secret-1234' }
  const retention = (headers: Record<string, string> = {}) =>
    app.request('/api/admin/retention', { method: 'POST', headers }, withToken as never)

  test('is a 404 when no token is configured', async () => {
    const res = await call('/api/admin/retention', { method: 'POST' })
    expect(res.status).toBe(404)
  })

  test('refuses a missing or wrong token', async () => {
    for (const headers of [{}, { 'x-retention-token': 'wrong' }, { 'x-retention-token': 'cron-secret-123' }]) {
      const res = await retention(headers)
      expect(res.status).toBe(403)
    }
  })

  test('the right token reaches the database step', async () => {
    const res = await retention({ 'x-retention-token': 'cron-secret-1234' })
    expect(res.status).toBe(503)
  })
})

describe('csv export', () => {
  test('quotes, escapes and defuses spreadsheet formulas', () => {
    expect(
      csv([
        ['name', 'email'],
        ['=HYPERLINK("http://evil")', 'a@example.com'],
        ['Ada, Jr.', 'ada@example.com'],
        ['-1+2', 'x@example.com'],
        [null, 0],
      ]),
    ).toBe(
      [
        'name,email',
        `"'=HYPERLINK(""http://evil"")",a@example.com`,
        '"Ada, Jr.",ada@example.com',
        "'-1+2,x@example.com",
        ',0',
      ].join('\n'),
    )
  })
})
