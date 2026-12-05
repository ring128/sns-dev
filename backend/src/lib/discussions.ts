import type { FastifyInstance } from 'fastify'
import { publicTopic, topicSummaries } from './topics.js'
import { prisma } from './prisma.js'
import { auth, appOrigin } from './auth.js'
import { fromNodeHeaders } from 'better-auth/node'

const authorSelect = { name: true, profile: { select: { handle: true, avatar: true } } }
const positiveId = { type: 'integer', minimum: 1, maximum: 2147483647 }
const idSchema = { type: 'object', required: ['id'], properties: { id: positiveId } }

export function registerDiscussions(app: FastifyInstance) {
  async function session(headers: Parameters<typeof fromNodeHeaders>[0]) {
    return (await auth.api.getSession({ headers: fromNodeHeaders(headers) }))?.user
  }

  app.get<{ Params: { id: number } }>(
    '/api/topics/:id/opinions',
    {
      schema: { params: idSchema },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store')
      const topic = await prisma.topic.findUnique({ where: { id: request.params.id } })
      if (!topic) return reply.code(404).send({ error: '議題が見つかりません' })
      const user = await session(request.headers)
      const opinions = await prisma.opinion.findMany({
        where: { topicId: topic.id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: {
          author: { select: authorSelect },
          _count: { select: { empathies: true } },
          empathies: { where: { userId: user?.id ?? '' }, select: { userId: true } },
        },
      })
      return {
        topic: (await topicSummaries([topic]))[0],
        opinions: opinions.map(({ empathies, _count, createdAt, ...opinion }) => ({
          ...opinion,
          createdMonth: createdAt.toISOString().slice(0, 7),
          empathyCount: _count.empathies,
          empathized: empathies.length > 0,
        })),
      }
    },
  )

  app.post<{ Params: { id: number }; Body: { body: string } }>(
    '/api/topics/:id/opinions',
    {
      schema: {
        params: idSchema,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['body'],
          properties: { body: { type: 'string', minLength: 1, maxLength: 2000 } },
        },
      },
    },
    async (request, reply) => {
      if (request.headers.origin !== appOrigin)
        return reply.code(403).send({ error: '送信元が不正です' })
      const user = await session(request.headers)
      if (!user) return reply.code(401).send({ error: '投稿するにはログインしてください' })
      const body = request.body.body.trim()
      if (!body) return reply.code(400).send({ error: '意見を入力してください' })
      const topic = await prisma.topic.findUnique({ where: { id: request.params.id } })
      if (!topic) return reply.code(404).send({ error: '議題が見つかりません' })
      const opinion = await prisma.$transaction(async (tx) => {
        const created = await tx.opinion.create({
          data: { body, topicId: topic.id, authorId: user.id },
        })
        if (topic.authorId && topic.authorId !== user.id) {
          await tx.notification.create({
            data: {
              kind: 'opinion',
              recipientId: topic.authorId,
              actorId: user.id,
              opinionId: created.id,
            },
          })
        }
        return created
      })
      return reply.code(201).send(publicTopic(opinion))
    },
  )

  app.put<{ Params: { id: number }; Body: { active: boolean } }>(
    '/api/opinions/:id/empathy',
    {
      schema: {
        params: idSchema,
        body: {
          type: 'object',
          required: ['active'],
          additionalProperties: false,
          properties: { active: { type: 'boolean' } },
        },
      },
    },
    async (request, reply) => {
      if (request.headers.origin !== appOrigin)
        return reply.code(403).send({ error: '送信元が不正です' })
      const user = await session(request.headers)
      if (!user) return reply.code(401).send({ error: '共感するにはログインしてください' })
      const opinion = await prisma.opinion.findUnique({ where: { id: request.params.id } })
      if (!opinion) return reply.code(404).send({ error: '意見が見つかりません' })
      const result = await prisma.$transaction(async (tx) => {
        const where = { opinionId: opinion.id, userId: user.id }
        if (request.body.active) {
          await tx.empathy.upsert({ where: { opinionId_userId: where }, create: where, update: {} })
          if (opinion.authorId !== user.id) {
            const notice = {
              recipientId: opinion.authorId,
              actorId: user.id,
              opinionId: opinion.id,
              kind: 'empathy',
            }
            await tx.notification.upsert({
              where: { recipientId_actorId_opinionId_kind: notice },
              create: notice,
              update: {},
            })
          }
        } else {
          await tx.empathy.deleteMany({ where })
          await tx.notification.deleteMany({
            where: { actorId: user.id, opinionId: opinion.id, kind: 'empathy' },
          })
        }
        return {
          empathized: request.body.active,
          empathyCount: await tx.empathy.count({ where: { opinionId: opinion.id } }),
        }
      })
      return result
    },
  )

  app.get('/api/me/opinions', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    const user = await session(request.headers)
    if (!user) return reply.code(401).send({ error: 'ログインしてください' })
    const opinions = await prisma.opinion.findMany({
      where: { authorId: user.id },
      orderBy: { createdAt: 'desc' },
      include: { topic: true },
    })
    return opinions.map(({ createdAt, topic, ...opinion }) => ({
      ...opinion,
      createdMonth: createdAt.toISOString().slice(0, 7),
      topic: publicTopic(topic),
    }))
  })

  app.get('/api/trends', async () => {
    const topics = await prisma.topic.findMany({
      where: { opinions: { some: { createdAt: { gte: new Date(Date.now() - 7 * 86400000) } } } },
      include: {
        _count: {
          select: {
            opinions: {
              where: { createdAt: { gte: new Date(Date.now() - 7 * 86400000) } },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })
    return topicSummaries(topics.sort((a, b) => b._count.opinions - a._count.opinions).slice(0, 20))
  })

  app.get('/api/notifications', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    const user = await session(request.headers)
    if (!user) return reply.code(401).send({ error: 'ログインしてください' })
    const notices = await prisma.notification.findMany({
      where: { recipientId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { actor: { select: { name: true } }, opinion: { include: { topic: true } } },
    })
    return notices.map(({ createdAt, opinion, ...notice }) => ({
      ...notice,
      createdMonth: createdAt.toISOString().slice(0, 7),
      opinion: { ...opinion, createdAt: undefined, topic: publicTopic(opinion.topic) },
    }))
  })

  app.post('/api/notifications/read', async (request, reply) => {
    if (request.headers.origin !== appOrigin)
      return reply.code(403).send({ error: '送信元が不正です' })
    const user = await session(request.headers)
    if (!user) return reply.code(401).send({ error: 'ログインしてください' })
    await prisma.notification.updateMany({
      where: { recipientId: user.id, readAt: null },
      data: { readAt: new Date() },
    })
    return { ok: true }
  })
}
