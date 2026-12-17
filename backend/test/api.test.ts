import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { test } from 'node:test'

const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test')) {
  throw new Error('TEST_DATABASE_URL must point to a separate database ending in _test')
}
process.env.DATABASE_URL = databaseUrl
process.env.NODE_ENV = 'test'
process.env.BETTER_AUTH_SECRET = 'test-only-secret-at-least-32-characters-long'
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com'
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret'
process.env.APP_ORIGIN = 'http://localhost:5173'

const { app } = await import('../src/server.js')
const { prisma } = await import('../src/lib/prisma.js')
const { auth } = await import('../src/lib/auth.js')

test('authenticated profiles and topic ownership', async (t) => {
  const userIds = [randomUUID(), randomUUID()]
  const topicIds: number[] = []
  const tokens = [randomUUID(), randomUUID()]
  const cookies = tokens.map((token) => {
    const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET!)
      .update(token)
      .digest('base64')
    return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`
  })
  const headers = { cookie: cookies[0]!, origin: process.env.APP_ORIGIN! }
  try {
    for (const [index, id] of userIds.entries()) {
      await prisma.user.create({ data: { id, name: `Test ${index}`, email: `${id}@example.test` } })
      await prisma.session.create({
        data: {
          id: randomUUID(),
          userId: id,
          token: tokens[index]!,
          expiresAt: new Date(Date.now() + 3600000),
        },
      })
    }

    await t.test('private routes reject guests and forged origins', async () => {
      assert.equal((await app.inject({ url: '/api/me' })).statusCode, 401)
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/topics',
            headers: { origin: process.env.APP_ORIGIN! },
            payload: { title: 'guest' },
          })
        ).statusCode,
        401,
      )
      assert.equal(
        (
          await app.inject({
            method: 'PATCH',
            url: '/api/me',
            headers: { ...headers, origin: 'https://other.test' },
            payload: { bio: 'bad' },
          })
        ).statusCode,
        403,
      )
    })

    await t.test('profile changes persist and do not affect another user', async () => {
      const me = await app.inject({ url: '/api/me', headers })
      assert.equal(me.statusCode, 200)
      assert.equal(me.json().theme, 'dark')
      assert.equal(me.json().backgroundColor, '#F8F5ED')
      assert.equal(me.json().fontSizeLevel, 3)
      const image = 'data:image/png;base64,iVBORw0KGgo='
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/me',
        headers,
        payload: {
          name: 'New name',
          handle: `test_${userIds[0]!.replaceAll('-', '').slice(0, 12)}`,
          bio: 'One line',
          details: 'Longer profile',
          detailImage: image,
          theme: 'custom',
          backgroundColor: '#123456',
          fontSizeLevel: 5,
        },
      })
      assert.equal(response.statusCode, 200, response.body)
      const saved = await prisma.profile.findUniqueOrThrow({ where: { userId: userIds[0]! } })
      assert.equal(saved.details, 'Longer profile')
      assert.equal(saved.detailImage, image)
      assert.equal(saved.theme, 'custom')
      const reload = await app.inject({ url: '/api/me', headers })
      assert.equal(reload.json().backgroundColor, '#123456')
      assert.equal(reload.json().fontSizeLevel, 5)
      assert.equal(reload.json().name, 'New name')
      await prisma.user.update({
        where: { id: userIds[0]! },
        data: { image: 'https://example.test/google-avatar.png' },
      })
      const resetIcon = await app.inject({
        method: 'PATCH',
        url: '/api/me',
        headers,
        payload: { avatar: null },
      })
      assert.equal(resetIcon.statusCode, 200)
      assert.equal(resetIcon.json().image, null)
      assert.equal((await app.inject({ url: '/api/me', headers })).json().image, null)
      const other = await app.inject({ url: '/api/me', headers: { cookie: cookies[1]! } })
      assert.equal(other.json().name, 'Test 1')
      const conflict = await app.inject({
        method: 'PATCH',
        url: '/api/me',
        headers: { ...headers, cookie: cookies[1]! },
        payload: { handle: saved.handle },
      })
      assert.equal(conflict.statusCode, 409)
    })

    await t.test('invalid profile fields and unsafe image types are rejected', async () => {
      for (const payload of [
        { bio: 'two\nlines' },
        { avatar: 'data:image/svg+xml;base64,AAAA' },
        { handle: 'a' },
        { userId: userIds[1] },
        { name: '   ' },
        { backgroundColor: 'red' },
        { fontSizeLevel: 0 },
        { fontSizeLevel: 6 },
        { fontSizeLevel: 2.5 },
      ]) {
        assert.equal(
          (await app.inject({ method: 'PATCH', url: '/api/me', headers, payload })).statusCode,
          400,
        )
      }
    })

    await t.test('topics belong to their author', async () => {
      const created = await app.inject({
        method: 'POST',
        url: '/api/topics',
        headers,
        payload: { title: 'A test question?' },
      })
      assert.equal(created.statusCode, 201, created.body)
      topicIds.push(created.json().id)
      assert.equal(created.json().authorId, userIds[0])
      const mine = await app.inject({ url: '/api/me/topics', headers })
      assert(mine.json().some((topic: { id: number }) => topic.id === created.json().id))
      const theirs = await app.inject({ url: '/api/me/topics', headers: { cookie: cookies[1]! } })
      assert(!theirs.json().some((topic: { id: number }) => topic.id === created.json().id))
    })

    await t.test('opinions, empathies, trends and notifications persist per user', async () => {
      const topic = await prisma.topic.create({
        data: { title: 'Discussion', authorId: userIds[0]! },
      })
      topicIds.push(topic.id)
      const otherHeaders = { ...headers, cookie: cookies[1]! }
      const url = '/api/topics/' + topic.id + '/opinions'
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url,
            headers: { origin: process.env.APP_ORIGIN! },
            payload: { body: 'Guest' },
          })
        ).statusCode,
        401,
      )
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url,
            headers: otherHeaders,
            payload: { body: '   ' },
          })
        ).statusCode,
        400,
      )
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url,
            headers: { ...otherHeaders, origin: 'https://other.test' },
            payload: { body: 'wrong origin' },
          })
        ).statusCode,
        403,
      )
      const created = await app.inject({
        method: 'POST',
        url,
        headers: otherHeaders,
        payload: { body: 'An opinion' },
      })
      assert.equal(created.statusCode, 201, created.body)
      const opinionId = created.json().id
      const list = (await app.inject({ url })).json()
      assert.equal(list.opinions[0].body, 'An opinion')
      assert.equal(list.opinions[0].author.name, 'Test 1')
      assert.equal(list.opinions[0].author.email, undefined)
      const empathyUrl = '/api/opinions/' + opinionId + '/empathy'
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: empathyUrl,
            payload: { active: true },
            headers: { origin: process.env.APP_ORIGIN! },
          })
        ).statusCode,
        401,
      )
      for (let i = 0; i < 2; i++) {
        const like = await app.inject({
          method: 'PUT',
          url: empathyUrl,
          headers,
          payload: { active: true },
        })
        assert.equal(like.statusCode, 200, like.body)
        assert.equal(like.json().empathyCount, 1)
      }
      assert.equal((await app.inject({ url, headers })).json().opinions[0].empathized, true)
      const mine = (await app.inject({ url: '/api/me/opinions', headers: otherHeaders })).json()
      assert(mine.some((item: { id: number }) => item.id === opinionId))
      const trends = (await app.inject({ url: '/api/trends' })).json()
      assert(trends.some((item: { id: number }) => item.id === topic.id))
      const notifications = (await app.inject({ url: '/api/notifications', headers })).json()
      assert(notifications.some((item: { kind: string }) => item.kind === 'opinion'))
      const otherNotifications = (
        await app.inject({ url: '/api/notifications', headers: otherHeaders })
      ).json()
      assert.equal(
        otherNotifications.filter((item: { kind: string }) => item.kind === 'empathy').length,
        1,
      )
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/notifications/read',
            headers,
            payload: {},
          })
        ).statusCode,
        200,
      )
      assert(
        (await app.inject({ url: '/api/notifications', headers }))
          .json()
          .every((item: { readAt: string | null }) => item.readAt !== null),
      )
      assert.equal((await app.inject({ url: '/api/topics/2147483647/opinions' })).statusCode, 404)
      const unlike = await app.inject({
        method: 'PUT',
        url: empathyUrl,
        headers,
        payload: { active: false },
      })
      assert.equal(unlike.json().empathyCount, 0)
    })

    await t.test('tags, search, month dates, view counts and summaries work', async () => {
      const created = await app.inject({
        method: 'POST',
        url: '/api/topics',
        headers,
        payload: { title: 'Searchable topic', tags: ['#生活', 'ＴＥＳＴ', 'test'] },
      })
      assert.equal(created.statusCode, 201, created.body)
      const topic = created.json()
      topicIds.push(topic.id)
      assert.deepEqual(topic.tags, ['生活', 'test'])
      assert.equal(topic.createdAt, undefined)
      assert.match(topic.createdMonth, /^\d{4}-\d{2}$/)
      assert.equal(topic.opinionCount, 0)
      assert.equal(topic.empathyCount, 0)
      const search = (
        await app.inject({ url: '/api/topics', query: { q: 'SEARCHABLE', tag: '#生活' } })
      ).json()
      assert.equal(search.length, 1)
      assert.equal(search[0].id, topic.id)
      assert.deepEqual(
        (await app.inject({ url: '/api/topics', query: { q: 'missing', tag: '生活' } })).json(),
        [],
      )
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/topics',
            headers,
            payload: { title: 'bad', tags: [' '] },
          })
        ).statusCode,
        400,
      )
      const url = '/api/topics/' + topic.id
      await Promise.all(
        Array.from({ length: 5 }, () =>
          app.inject({
            method: 'POST',
            url: url + '/views',
            headers: { origin: process.env.APP_ORIGIN! },
          }),
        ),
      )
      const opinion = await app.inject({
        method: 'POST',
        url: url + '/opinions',
        headers,
        payload: { body: 'Count this' },
      })
      await app.inject({
        method: 'PUT',
        url: '/api/opinions/' + opinion.json().id + '/empathy',
        headers,
        payload: { active: true },
      })
      const detail = (await app.inject({ url: url + '/opinions' })).json()
      assert.equal(detail.topic.views, 5)
      assert.equal(detail.topic.opinionCount, 1)
      assert.equal(detail.topic.empathyCount, 1)
      assert.equal(detail.opinions[0].createdAt, undefined)
      assert.match(detail.opinions[0].createdMonth, /^\d{4}-\d{2}$/)
    })

    await t.test('auth status, bridge cookies and sign-out work', async () => {
      assert.equal((await app.inject({ url: '/api/auth-status' })).json().googleReady, true)
      const session = await app.inject({ url: '/api/auth/get-session', headers })
      assert.equal(session.statusCode, 200)
      assert.equal(session.json().user.id, userIds[0])
      const logout = await app.inject({
        method: 'POST',
        url: '/api/auth/sign-out',
        headers,
        payload: {},
      })
      assert.equal(logout.statusCode, 200, logout.body)
      assert(logout.headers['set-cookie'])
      assert.equal((await app.inject({ url: '/api/me', headers })).statusCode, 401)
    })

    await t.test('Google callback creates an account and a usable session', async (t) => {
      const signIn = await app.inject({
        method: 'POST',
        url: '/api/auth/sign-in/social',
        headers: { origin: process.env.APP_ORIGIN! },
        payload: {
          provider: 'google',
          callbackURL: process.env.APP_ORIGIN!,
        },
      })
      assert.equal(signIn.statusCode, 200, signIn.body)
      const url = new URL(signIn.json().url)
      assert.equal(url.hostname, 'accounts.google.com')
      assert.equal(
        url.searchParams.get('redirect_uri'),
        'http://localhost:5173/api/auth/callback/google',
      )
      assert.equal(url.searchParams.get('client_id'), process.env.GOOGLE_CLIENT_ID)
      const state = url.searchParams.get('state')
      assert.ok(state)
      const stateCookies = signIn.cookies.map(({ name, value }) => name + '=' + value).join('; ')
      assert.ok(stateCookies)

      // Only replace the exchange with Google. State, cookies and all DB writes use Better Auth.
      const google = (await auth.$context).socialProviders.find(
        (provider) => provider.id === 'google',
      )
      assert.ok(google)
      const subject = randomUUID()
      const email = subject + '@example.test'
      t.mock.method(google, 'validateAuthorizationCode', async () => ({
        accessToken: 'test-token',
      }))
      t.mock.method(google, 'getUserInfo', async () => ({
        user: { name: 'Google test user', email, emailVerified: true },
        data: { sub: subject },
      }))
      t.after(async () => {
        await prisma.user.deleteMany({ where: { email } })
      })

      const callback = await app.inject({
        url: '/api/auth/callback/google',
        query: { state, code: 'test-code' },
        headers: { cookie: stateCookies },
      })
      assert.equal(callback.statusCode, 302)
      assert.equal(callback.headers.location, process.env.APP_ORIGIN)
      // Reopen with only the persistent session cookie, without OAuth state or client storage.
      const session = callback.cookies.find(({ name }) => name === 'better-auth.session_token')
      assert.ok(session && Number(session.maxAge) > 0)
      const cookie = session.name + '=' + session.value
      const me = await app.inject({ url: '/api/me', headers: { cookie } })
      assert.equal(me.statusCode, 200)
      assert.equal(me.json().name, 'Google test user')
      const account = await prisma.account.findFirstOrThrow({
        where: { providerId: 'google', accountId: subject },
      })
      assert.equal(account.userId, me.json().id)
      const topic = await app.inject({
        method: 'POST',
        url: '/api/topics',
        headers: { cookie, origin: process.env.APP_ORIGIN! },
        payload: { title: 'Google login test' },
      })
      assert.equal(topic.statusCode, 201)
      topicIds.push(topic.json().id)
      assert.equal(topic.json().authorId, account.userId)
    })

    await t.test('Google consent cancellation returns to the app', async () => {
      const origin = process.env.APP_ORIGIN!
      const start = await app.inject({
        method: 'POST',
        url: '/api/auth/sign-in/social',
        headers: { origin },
        payload: {
          provider: 'google',
          callbackURL: origin,
          errorCallbackURL: origin + '/?authError=1',
        },
      })
      const state = new URL(start.json().url).searchParams.get('state')
      assert.ok(state)
      const cancelled = await app.inject({
        url: '/api/auth/callback/google',
        query: { state, error: 'access_denied' },
        headers: { cookie: start.cookies.map(({ name, value }) => name + '=' + value).join('; ') },
      })
      assert.equal(cancelled.statusCode, 302)
      const destination = new URL(String(cancelled.headers.location))
      assert.equal(destination.origin, origin)
      assert.equal(destination.searchParams.get('authError'), '1')
      assert.equal(destination.searchParams.get('error'), 'access_denied')
    })
  } finally {
    await prisma.topic.deleteMany({ where: { id: { in: topicIds } } })
    await prisma.user.deleteMany({ where: { id: { in: userIds } } })
    await app.close()
    await prisma.$disconnect()
  }
})
