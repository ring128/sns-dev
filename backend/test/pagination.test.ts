import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test')) {
  throw new Error('TEST_DATABASE_URL must point to a separate database ending in _test')
}
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = databaseUrl
process.env.LOG_LEVEL = 'silent'
process.env.BETTER_AUTH_SECRET = 'test-only-secret-at-least-32-characters-long'
process.env.APP_ORIGIN = 'http://localhost:5173'
const { app } = await import('../src/server.js')
const { prisma } = await import('../src/lib/prisma.js')
const { createHmac } = await import('node:crypto')
test('all feeds paginate with stable cursors and accurate unread counts', async () => {
  const id = randomUUID()
  const other = randomUUID()
  try {
    await prisma.user.createMany({
      data: [id, other].map((id) => ({ id, name: id, email: id + '@example.test' })),
    })
    await prisma.session.create({
      data: { id, userId: id, token: id, expiresAt: new Date(Date.now() + 3600000) },
    })
    const sig = createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(id).digest('base64')
    const headers = { cookie: 'better-auth.session_token=' + encodeURIComponent(id + '.' + sig) }
    const sameDate = new Date()
    const topics = await prisma.topic.createManyAndReturn({
      data: Array.from({ length: 45 }, (_, i) => ({
        title: 'Paging ' + i,
        authorId: id,
        createdAt: sameDate,
        tags: [id],
      })),
    })
    for (const topic of topics)
      await prisma.opinion.createMany({
        data: Array.from({ length: 2 }, () => ({
          topicId: topic.id,
          authorId: id,
          body: 'trend',
          createdAt: sameDate,
        })),
      })
    const opinions = await prisma.opinion.createManyAndReturn({
      data: Array.from({ length: 45 }, () => ({
        topicId: topics[0]!.id,
        authorId: id,
        body: 'paging',
        createdAt: sameDate,
      })),
    })
    await prisma.notification.createMany({
      data: opinions.map((opinion) => ({
        recipientId: id,
        actorId: other,
        opinionId: opinion.id,
        kind: 'opinion',
        createdAt: sameDate,
      })),
    })
    for (const url of [
      '/api/topics?tag=' + id,
      '/api/me/topics',
      '/api/me/opinions',
      '/api/notifications',
      '/api/trends',
      '/api/topics/' + topics[0]!.id + '/opinions',
    ]) {
      let cursor = ''
      const ids: number[] = []
      const lengths: number[] = []
      do {
        const response = await app.inject({
          url: url + (url.includes('?') ? '&' : '?') + 'cursor=' + cursor,
          headers,
        })
        assert.equal(response.statusCode, 200, response.body)
        const data = response.json()
        const items = Array.isArray(data) ? data : data.opinions
        assert(items.length <= 20)
        lengths.push(items.length)
        ids.push(...items.map((item: { id: number }) => item.id))
        cursor = String(response.headers['x-next-cursor'] ?? '')
      } while (cursor)
      assert.equal(ids.length, new Set(ids).size)
      const expected = url.includes('/topics/') ? 47 : url === '/api/me/opinions' ? 135 : 45
      if (url !== '/api/trends') assert.equal(ids.length, expected, url)
      else assert(topics.every((topic) => ids.includes(topic.id)))
      assert.equal(lengths[0], 20)
    }
    const unread = await app.inject({ url: '/api/notifications/unread-count', headers })
    assert.equal(unread.json().count, 45)
    assert.equal((await app.inject({ url: '/api/topics?cursor=invalid' })).statusCode, 400)
  } finally {
    await prisma.topic.deleteMany({ where: { authorId: id } })
    await prisma.user.deleteMany({ where: { id: { in: [id, other] } } })
    await app.close()
    await prisma.$disconnect()
  }
})
