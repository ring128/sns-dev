import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import { fileURLToPath } from 'node:url'
import { prisma } from './lib/prisma.js'
import { fromNodeHeaders } from 'better-auth/node'
import { auth, appOrigin, googleReady } from './lib/auth.js'
import { getViewer, validImage } from './lib/profile.js'
import { normalizeTag, topicSummaries } from './lib/topics.js'
import {
  pageQuery,
  pageRows,
  pageSize,
  pageWhere,
  readCursor,
  type PageQuery,
} from './lib/pagination.js'
import { registerDiscussions } from './lib/discussions.js'
import { registerDeletions } from './lib/deletions.js'
import { registerAccounts } from './lib/accounts.js'

export const app = Fastify({
  logger: {
    serializers: {
      req(request) {
        // OAuth callback URLs carry a one-time code and state in the query string.
        const url = request.url
        return {
          method: request.method,
          url: url.startsWith('/api/auth/') ? url.replace(/\?.*$/, '') : url,
          host: request.host,
          remoteAddress: request.ip,
        }
      },
    },
  },
  bodyLimit: 2_000_000,
  ajv: { customOptions: { removeAdditional: false } },
})

app.route({
  method: ['GET', 'POST'],
  url: '/api/auth/*',
  async handler(request, reply) {
    if (request.url.startsWith('/api/auth/sign-in') && !googleReady) {
      return reply.code(503).send({ error: 'Googleログインの設定がまだ完了していません' })
    }
    const response = await auth.handler(
      new Request(new URL(request.url, appOrigin), {
        method: request.method,
        headers: fromNodeHeaders(request.headers),
        ...(request.body ? { body: JSON.stringify(request.body) } : {}),
      }),
    )
    reply.code(response.status)
    response.headers.forEach((value, key) => {
      if (key !== 'set-cookie') reply.header(key, value)
    })
    const cookies = response.headers.getSetCookie()
    if (cookies.length) reply.header('set-cookie', cookies)
    return reply.send(await response.text())
  },
})

app.get('/api/auth-status', async () => ({ googleReady }))

async function currentUser(headers: Parameters<typeof fromNodeHeaders>[0]) {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(headers) })
  return session?.user ?? null
}

app.get('/api/me', async (request, reply) => {
  reply.header('Cache-Control', 'no-store')
  const user = await currentUser(request.headers)
  if (!user) return reply.code(401).send({ error: 'ログインしてください' })
  return getViewer(user.id)
})

type ProfileInput = {
  name?: string
  handle?: string
  bio?: string
  details?: string
  avatar?: string | null
  detailImage?: string | null
  theme?: 'dark' | 'light' | 'custom'
  backgroundColor?: string
  fontSizeLevel?: number
}

app.patch<{ Body: ProfileInput }>(
  '/api/me',
  {
    schema: {
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 50 },
          handle: { type: 'string', pattern: '^[a-zA-Z0-9_]{3,30}$' },
          bio: { type: 'string', maxLength: 160, pattern: '^[^\\r\\n]*$' },
          details: { type: 'string', maxLength: 5000 },
          avatar: { type: ['string', 'null'], maxLength: 950000 },
          detailImage: { type: ['string', 'null'], maxLength: 950000 },
          theme: { type: 'string', enum: ['dark', 'light', 'custom'] },
          backgroundColor: { type: 'string', pattern: '^#[A-Fa-f0-9]{6}$', maxLength: 7 },
          fontSizeLevel: { type: 'integer', minimum: 1, maximum: 5 },
        },
      },
    },
  },
  async (request, reply) => {
    if (request.headers.origin !== appOrigin)
      return reply.code(403).send({ error: '送信元が不正です' })
    const user = await currentUser(request.headers)
    if (!user) return reply.code(401).send({ error: 'ログインしてください' })
    const { name, handle, ...data } = request.body
    if (
      (name !== undefined && !name.trim()) ||
      !validImage(data.avatar) ||
      !validImage(data.detailImage)
    ) {
      return reply.code(400).send({ error: '入力内容または画像の形式を確認してください' })
    }
    await getViewer(user.id)
    try {
      await prisma.$transaction(async (tx) => {
        if (name !== undefined)
          await tx.user.update({ where: { id: user.id }, data: { name: name.trim() } })
        await tx.profile.update({
          where: { userId: user.id },
          data: {
            ...data,
            ...(handle !== undefined ? { handle: handle.toLowerCase() } : {}),
          },
        })
      })
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        return reply.code(409).send({ error: 'このIDはすでに使われています' })
      }
      throw error
    }
    return getViewer(user.id)
  },
)

app.get<{ Querystring: PageQuery }>(
  '/api/me/topics',
  { schema: { querystring: pageQuery } },
  async (request, reply) => {
    const user = await currentUser(request.headers)
    if (!user) return reply.code(401).send({ error: 'ログインしてください' })
    return topicSummaries(
      pageRows(
        await prisma.topic.findMany({
          where: { authorId: user.id, ...pageWhere(readCursor(request.query.cursor)) },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: pageSize + 1,
        }),
        reply,
      ),
    )
  },
)

app.get('/api/health', async () => {
  return { status: 'ok' }
}) // health check endpoint

app.get<{ Querystring: PageQuery & { q?: string; tag?: string } }>(
  '/api/topics',
  {
    schema: {
      querystring: {
        type: 'object',
        properties: {
          ...pageQuery.properties,
          q: { type: 'string', maxLength: 200 },
          tag: { type: 'string', maxLength: 40 },
        },
      },
    },
  },
  async (request, reply) => {
    const cursor = readCursor(request.query.cursor)
    const q = request.query.q?.trim()
    const tag = normalizeTag(request.query.tag ?? '')
    return topicSummaries(
      pageRows(
        await prisma.topic.findMany({
          where: {
            ...pageWhere(cursor),
            ...(q ? { title: { contains: q, mode: 'insensitive' as const } } : {}),
            ...(tag ? { tags: { has: tag } } : {}),
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: pageSize + 1,
        }),
        reply,
      ),
    )
  },
)

app.post<{ Params: { id: number } }>(
  '/api/topics/:id/views',
  {
    schema: {
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'integer', minimum: 1, maximum: 2147483647 },
        },
      },
    },
  },
  async (request, reply) => {
    if (request.headers.origin !== appOrigin)
      return reply.code(403).send({ error: '送信元が不正です' })
    const changed = await prisma.topic.updateMany({
      where: { id: request.params.id },
      data: { views: { increment: 1 } },
    })
    if (!changed.count) return reply.code(404).send({ error: '議題が見つかりません' })
    return prisma.topic.findUnique({ where: { id: request.params.id }, select: { views: true } })
  },
)

app.post<{ Body: { title: string; tags?: string[] } }>(
  '/api/topics',
  {
    schema: {
      body: {
        type: 'object',
        required: ['title'],
        additionalProperties: false,
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 200 },
          tags: {
            type: 'array',
            maxItems: 5,
            items: { type: 'string', minLength: 1, maxLength: 40 },
          },
        },
      },
    },
  },
  async (request, reply) => {
    if (request.headers.origin !== appOrigin)
      return reply.code(403).send({ error: '送信元が不正です' })
    const user = await currentUser(request.headers)
    if (!user) return reply.code(401).send({ error: '投稿するにはログインしてください' })
    const title = request.body.title.trim()
    if (!title) return reply.code(400).send({ error: '議題を入力してください' })
    const tags = [...new Set((request.body.tags ?? []).map(normalizeTag))]
    if (tags.some((tag) => !tag || tag.length > 30 || /[\s#]/u.test(tag))) {
      return reply.code(400).send({ error: 'タグは空白・#を含めず30文字以内で入力してください' })
    }
    const topic = await prisma.topic.create({ data: { title, tags, authorId: user.id } })
    return reply.code(201).send((await topicSummaries([topic]))[0])
  }, // Save the topic and return it
) // Register the topic creation endpoint

registerDiscussions(app)
registerDeletions(app)
registerAccounts(app)

if (process.env.NODE_ENV === 'production') {
  app.get('/', async (request, reply) =>
    reply.redirect(
      '/home' + (request.url.includes('?') ? request.url.slice(request.url.indexOf('?')) : ''),
    ),
  )
  app.get('/home', async (_request, reply) => reply.sendFile('index.html'))
  app.get('/favicon.svg', async (_request, reply) => reply.sendFile('favicon.svg'))
  for (const path of ['/trend', '/settings', '/profile', '/notifications']) {
    app.get(path, async (_request, reply) => reply.sendFile('index.html'))
  }
  app.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    if (!/^[1-9]\d*$/.test(request.params.id))
      return reply.code(404).send({ error: 'ページが見つかりません' })
    return reply.sendFile('index.html')
  })
  app.register(fastifyStatic, {
    root: fileURLToPath(new URL('../../frontend/dist/', import.meta.url)),
  })
}

if (process.env.NODE_ENV !== 'test')
  app
    .listen({
      port: Number(process.env.PORT || 3000),
      host: process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
    })
    .catch((error) => {
      app.log.error(error)
      process.exit(1)
    }) // Start the server; log the error and exit if startup fails
