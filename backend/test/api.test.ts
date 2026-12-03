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

    await t.test('Google sign-in builds the expected callback and sets OAuth cookies', async () => {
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
      assert(signIn.headers['set-cookie'])
    })
  } finally {
    await prisma.topic.deleteMany({ where: { id: { in: topicIds } } })
    await prisma.user.deleteMany({ where: { id: { in: userIds } } })
    await app.close()
    await prisma.$disconnect()
  }
})
