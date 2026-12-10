import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { test } from 'node:test'

const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test'))
  throw new Error('TEST_DATABASE_URL must point to a separate database ending in _test')
process.env.DATABASE_URL = databaseUrl
process.env.NODE_ENV = 'test'
process.env.BETTER_AUTH_SECRET = 'test-only-secret-at-least-32-characters-long'
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com'
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret'
process.env.APP_ORIGIN = 'http://localhost:5173'
const { app } = await import('../src/server.js')
const { auth } = await import('../src/lib/auth.js')
const { prisma } = await import('../src/lib/prisma.js')
type Response = Awaited<ReturnType<typeof app.inject>>

class Browser {
  cookies = new Map<string, string>()
  headers() {
    return {
      origin: process.env.APP_ORIGIN!,
      cookie: [...this.cookies].map(([name, value]) => name + '=' + value).join('; '),
    }
  }
  apply(response: Response) {
    for (const cookie of response.cookies) {
      if (cookie.maxAge === 0 || !cookie.value) this.cookies.delete(cookie.name)
      else this.cookies.set(cookie.name, cookie.value)
    }
  }
  async get(url: string) {
    const response = await app.inject({ url, headers: this.headers() })
    this.apply(response)
    return response
  }
  async post(url: string, payload: object) {
    const response = await app.inject({ method: 'POST', url, payload, headers: this.headers() })
    this.apply(response)
    return response
  }
}

test('accounts are bound to browser cookies and logout only removes the active account', async (t) => {
  const ids = [randomUUID(), randomUUID(), randomUUID()]
  const tokens = ids.map(() => randomUUID())
  const browser = new Browser()
  const origin = process.env.APP_ORIGIN!
  const signed = (token: string) => {
    const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET!)
      .update(token)
      .digest('base64')
    return encodeURIComponent(token + '.' + signature)
  }
  const summary = (response: Response) => response.json() as { id: string; active: boolean }[]
  let googleIndex = 1
  try {
    for (const [i, id] of ids.entries()) {
      await prisma.user.create({ data: { id, name: 'Account ' + i, email: id + '@example.test' } })
      await prisma.account.create({
        data: { id: randomUUID(), userId: id, providerId: 'google', accountId: 'google-' + id },
      })
      await prisma.session.create({
        data: {
          id: randomUUID(),
          userId: id,
          token: tokens[i]!,
          expiresAt: new Date(Date.now() + 3600000),
        },
      })
      await prisma.profile.create({
        data: { userId: id, handle: 'account_' + i + '_' + id.slice(0, 8) },
      })
    }
    browser.cookies.set('better-auth.session_token', signed(tokens[0]!))
    const google = (await auth.$context).socialProviders.find(
      (provider) => provider.id === 'google',
    )!
    t.mock.method(google, 'validateAuthorizationCode', async () => ({ accessToken: 'test-token' }))
    t.mock.method(google, 'getUserInfo', async () => ({
      user: {
        name: 'Account ' + googleIndex,
        email: ids[googleIndex] + '@example.test',
        emailVerified: true,
      },
      data: { sub: 'google-' + ids[googleIndex] },
    }))

    async function startLogin() {
      const response = await browser.post('/api/auth/sign-in/social', {
        provider: 'google',
        callbackURL: origin + '/home',
        errorCallbackURL: origin + '/?authError=1',
      })
      assert.equal(response.statusCode, 200)
      const url = new URL(response.json().url)
      assert.equal(url.searchParams.get('prompt'), 'select_account')
      return url.searchParams.get('state')!
    }
    async function completeLogin(state: string, cancelled = false) {
      const response = await browser.get(
        '/api/auth/callback/google?' +
          new URLSearchParams(
            cancelled ? { state, error: 'access_denied' } : { state, code: 'test-code' },
          ),
      )
      assert.equal(response.statusCode, 302)
      if (!cancelled) assert.equal(response.headers.location, origin + '/home')
      return response
    }

    await t.test('legacy sessions remain visible without revealing tokens', async () => {
      assert.deepEqual(
        summary(await browser.get('/api/accounts')).map((account) => account.id),
        [ids[0]],
      )
      const result = await browser.get('/api/accounts')
      assert.equal(result.headers['cache-control'], 'no-store')
      assert(!result.body.includes(tokens[0]!))
      assert(!result.body.includes('@example.test'))
      assert.deepEqual((await app.inject({ url: '/api/accounts' })).json(), [])
    })

    await t.test(
      'unknown accounts, guests, forged cookies and origins cannot switch accounts',
      async () => {
        assert.equal(
          (await browser.post('/api/accounts/switch', { userId: ids[1] })).statusCode,
          401,
        )
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/accounts/switch',
              headers: { origin },
              payload: { userId: ids[0] },
            })
          ).statusCode,
          401,
        )
        for (const url of ['/api/accounts/switch', '/api/accounts/logout']) {
          const response = await app.inject({
            method: 'POST',
            url,
            headers: { ...browser.headers(), origin: 'https://other.test' },
            payload: url.endsWith('switch') ? { userId: ids[0] } : {},
          })
          assert.equal(response.statusCode, 403)
        }
        const forged = await app.inject({
          url: '/api/accounts',
          headers: {
            cookie:
              'better-auth.session_token_multi-' +
              tokens[1] +
              '=' +
              encodeURIComponent(tokens[1] + '.forged'),
          },
        })
        assert.deepEqual(forged.json(), [])
        assert.equal((await browser.get('/api/me')).json().id, ids[0])
      },
    )

    await t.test('adding a Google account preserves the existing login', async () => {
      await completeLogin(await startLogin())
      assert.equal((await browser.get('/api/me')).json().id, ids[1])
      const result = await browser.get('/api/accounts')
      const accounts = summary(result)
      assert.equal(accounts.length, 2)
      assert.deepEqual(new Set(accounts.map((account) => account.id)), new Set(ids.slice(0, 2)))
      assert.equal(accounts.find((account) => account.active)?.id, ids[1])
      const multiCookies = [...browser.cookies.keys()].filter((name) => name.includes('_multi-'))
      assert.equal(multiCookies.length, 2)
      const unrelated = new Browser()
      unrelated.cookies.set('better-auth.session_token', signed(tokens[2]!))
      assert.deepEqual(
        summary(await unrelated.get('/api/accounts')).map((account) => account.id),
        [ids[2]],
      )
    })

    await t.test('cancelling account addition keeps both accounts signed in', async () => {
      const response = await completeLogin(await startLogin(), true)
      assert.equal(new URL(String(response.headers.location)).searchParams.get('authError'), '1')
      assert.equal((await browser.get('/api/me')).json().id, ids[1])
      assert.equal(summary(await browser.get('/api/accounts')).length, 2)
    })

    await t.test('switching updates the session while preserving the other account', async () => {
      const response = await browser.post('/api/accounts/switch', { userId: ids[0] })
      assert.equal(response.statusCode, 200)
      assert.equal(response.json().id, ids[0])
      assert.equal(response.json().handle.startsWith('account_0_'), true)
      assert(
        response.cookies.some(
          (cookie) => cookie.name === 'better-auth.session_token' && cookie.httpOnly,
        ),
      )
      assert.equal((await browser.get('/api/me')).json().id, ids[0])
      assert.equal(summary(await browser.get('/api/accounts')).length, 2)
      assert.equal((await browser.post('/api/accounts/switch', { userId: ids[2] })).statusCode, 401)
    })

    await t.test('expired remembered sessions are excluded and cannot be activated', async () => {
      await prisma.session.updateMany({
        where: { userId: ids[2]! },
        data: { expiresAt: new Date(0) },
      })
      const name = 'better-auth.session_token_multi-' + tokens[2]!.toLowerCase()
      browser.cookies.set(name, signed(tokens[2]!))
      assert.equal(summary(await browser.get('/api/accounts')).length, 2)
      assert.equal((await browser.post('/api/accounts/switch', { userId: ids[2] })).statusCode, 401)
      browser.cookies.delete(name)
    })

    await t.test(
      'a remembered account can be selected when the active cookie is missing',
      async () => {
        browser.cookies.delete('better-auth.session_token')
        assert.equal((await browser.get('/api/me')).statusCode, 401)
        assert.equal(
          summary(await browser.get('/api/accounts')).filter((account) => account.active).length,
          0,
        )
        assert.equal(
          (await browser.post('/api/accounts/switch', { userId: ids[1] })).statusCode,
          200,
        )
        assert.equal((await browser.get('/api/me')).json().id, ids[1])
      },
    )

    await t.test('adding the same Google account does not duplicate the account list', async () => {
      googleIndex = 0
      await completeLogin(await startLogin())
      assert.equal((await browser.get('/api/me')).json().id, ids[0])
      assert.equal(summary(await browser.get('/api/accounts')).length, 2)
    })

    await t.test(
      'logging out selects the remaining account, then clears the last login',
      async () => {
        const first = await browser.post('/api/accounts/logout', {})
        assert.equal(first.statusCode, 200)
        assert.equal(first.json().viewer.id, ids[1])
        assert.equal((await browser.get('/api/me')).json().id, ids[1])
        assert.deepEqual(
          summary(await browser.get('/api/accounts')).map((account) => account.id),
          [ids[1]],
        )
        assert.equal(await prisma.session.count({ where: { userId: ids[0]! } }), 0)
        const last = await browser.post('/api/accounts/logout', {})
        assert.equal(last.statusCode, 200)
        assert.equal(last.json().viewer, null)
        assert.equal((await browser.get('/api/me')).statusCode, 401)
        assert.deepEqual((await browser.get('/api/accounts')).json(), [])
        assert.equal(await prisma.user.count({ where: { id: { in: ids } } }), 3)
      },
    )

    await t.test('logging out a legacy login still works', async () => {
      const token = randomUUID()
      await prisma.session.create({
        data: {
          id: randomUUID(),
          userId: ids[2]!,
          token,
          expiresAt: new Date(Date.now() + 3600000),
        },
      })
      browser.cookies.set('better-auth.session_token', signed(token))
      assert.equal((await browser.post('/api/accounts/logout', {})).statusCode, 200)
      assert.equal((await browser.get('/api/me')).statusCode, 401)
    })
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: ids } } })
    await app.close()
    await prisma.$disconnect()
  }
})
