import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { test } from 'node:test'

const databaseUrl = process.env.TEST_DATABASE_URL
if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test'))
  throw new Error('TEST_DATABASE_URL must point to a separate database ending in _test')
process.env.DATABASE_URL = databaseUrl
process.env.NODE_ENV = 'test'
process.env.BETTER_AUTH_SECRET = 'test-only-secret-at-least-32-characters-long'
process.env.APP_ORIGIN = 'http://localhost:5173'
const { app } = await import('../src/server.js')
const { prisma } = await import('../src/lib/prisma.js')

test('only authors can delete posts, including related data', async (t) => {
  const users = [randomUUID(), randomUUID()]
  const topicIds: number[] = []
  const cookies: string[] = []
  const origin = process.env.APP_ORIGIN!
  try {
    for (const id of users) {
      const token = randomUUID()
      await prisma.user.create({ data: { id, name: id, email: id + '@example.test' } })
      await prisma.session.create({
        data: {
          id: randomUUID(),
          userId: id,
          token,
          expiresAt: new Date(Date.now() + 3600000),
        },
      })
      const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET!)
        .update(token)
        .digest('base64')
      cookies.push('better-auth.session_token=' + encodeURIComponent(token + '.' + signature))
    }
    const owner = { origin, cookie: cookies[0]! }
    const other = { origin, cookie: cookies[1]! }
    const topic = await prisma.topic.create({ data: { title: 'Delete test', authorId: users[0]! } })
    const untouched = await prisma.topic.create({
      data: { title: 'Keep this', authorId: users[1]! },
    })
    const anonymous = await prisma.topic.create({ data: { title: 'Legacy post' } })
    topicIds.push(topic.id, untouched.id, anonymous.id)
    const opinion = await prisma.opinion.create({
      data: { topicId: topic.id, authorId: users[1]!, body: 'Own opinion' },
    })

    await t.test('guests, forged origins and other authors cannot delete', async () => {
      for (const [resource, id, author, nonAuthor] of [
        ['topics', topic.id, owner, other],
        ['opinions', opinion.id, other, owner],
      ] as const) {
        const url = '/api/' + resource + '/' + id
        assert.equal(
          (await app.inject({ method: 'DELETE', url, headers: { origin } })).statusCode,
          401,
        )
        assert.equal(
          (
            await app.inject({
              method: 'DELETE',
              url,
              headers: { ...author, origin: 'https://other.test' },
            })
          ).statusCode,
          403,
        )
        assert.equal(
          (await app.inject({ method: 'DELETE', url, headers: { cookie: author.cookie } }))
            .statusCode,
          403,
        )
        assert.equal(
          (await app.inject({ method: 'DELETE', url, headers: nonAuthor })).statusCode,
          404,
        )
        assert.equal(
          (await app.inject({ method: 'DELETE', url: '/api/' + resource + '/0', headers: author }))
            .statusCode,
          400,
        )
      }
      assert.equal(
        (await app.inject({ method: 'DELETE', url: '/api/topics/' + anonymous.id, headers: owner }))
          .statusCode,
        404,
      )
      assert.ok(await prisma.topic.findUnique({ where: { id: topic.id } }))
      assert.ok(await prisma.opinion.findUnique({ where: { id: opinion.id } }))
    })

    await t.test(
      'opinion deletion removes empathy and notifications but keeps its topic',
      async () => {
        await prisma.empathy.create({ data: { userId: users[0]!, opinionId: opinion.id } })
        await prisma.notification.createMany({
          data: [
            { recipientId: users[0]!, actorId: users[1]!, opinionId: opinion.id, kind: 'opinion' },
            { recipientId: users[1]!, actorId: users[0]!, opinionId: opinion.id, kind: 'empathy' },
          ],
        })
        const url = '/api/opinions/' + opinion.id
        assert.equal((await app.inject({ method: 'DELETE', url, headers: other })).statusCode, 200)
        assert.equal(await prisma.opinion.count({ where: { id: opinion.id } }), 0)
        assert.equal(await prisma.empathy.count({ where: { opinionId: opinion.id } }), 0)
        assert.equal(await prisma.notification.count({ where: { opinionId: opinion.id } }), 0)
        assert.ok(await prisma.topic.findUnique({ where: { id: topic.id } }))
        assert.equal((await app.inject({ method: 'DELETE', url, headers: other })).statusCode, 404)
        const detail = (await app.inject({ url: '/api/topics/' + topic.id + '/opinions' })).json()
        assert.equal(detail.topic.opinionCount, 0)
        assert.equal(detail.topic.empathyCount, 0)
      },
    )

    await t.test(
      'topic deletion cascades across authors and leaves unrelated posts intact',
      async () => {
        const nested = await prisma.opinion.create({
          data: { topicId: topic.id, authorId: users[1]!, body: 'Nested opinion' },
        })
        await prisma.empathy.create({ data: { userId: users[0]!, opinionId: nested.id } })
        await prisma.notification.create({
          data: {
            recipientId: users[0]!,
            actorId: users[1]!,
            opinionId: nested.id,
            kind: 'opinion',
          },
        })
        const url = '/api/topics/' + topic.id
        assert.equal((await app.inject({ method: 'DELETE', url, headers: owner })).statusCode, 200)
        assert.equal(await prisma.topic.count({ where: { id: topic.id } }), 0)
        assert.equal(await prisma.opinion.count({ where: { id: nested.id } }), 0)
        assert.equal(await prisma.empathy.count({ where: { opinionId: nested.id } }), 0)
        assert.equal(await prisma.notification.count({ where: { opinionId: nested.id } }), 0)
        assert.ok(await prisma.topic.findUnique({ where: { id: untouched.id } }))
        assert.equal((await app.inject({ url: url + '/opinions' })).statusCode, 404)
        assert.equal((await app.inject({ method: 'DELETE', url, headers: owner })).statusCode, 404)
        assert.equal(
          (await app.inject({ url: '/api/notifications/unread-count', headers: owner })).json()
            .count,
          0,
        )
      },
    )
  } finally {
    await prisma.topic.deleteMany({ where: { id: { in: topicIds } } })
    await prisma.user.deleteMany({ where: { id: { in: users } } })
    await app.close()
    await prisma.$disconnect()
  }
})
