import type { FastifyInstance } from 'fastify'
import { fromNodeHeaders } from 'better-auth/node'
import { auth, appOrigin } from './auth.js'
import { prisma } from './prisma.js'

export function registerDeletions(app: FastifyInstance) {
  for (const resource of ['topics', 'opinions'] as const) {
    app.delete<{ Params: { id: number } }>(
      '/api/' + resource + '/:id',
      {
        schema: {
          params: {
            type: 'object',
            required: ['id'],
            properties: { id: { type: 'integer', minimum: 1, maximum: 2147483647 } },
          },
        },
      },
      async (request, reply) => {
        if (request.headers.origin !== appOrigin)
          return reply.code(403).send({ error: '送信元が不正です' })
        const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) })
        if (!session) return reply.code(401).send({ error: 'ログインしてください' })
        const where = { id: request.params.id, authorId: session.user.id }
        const deleted =
          resource === 'topics'
            ? await prisma.topic.deleteMany({ where })
            : await prisma.opinion.deleteMany({ where })
        if (!deleted.count)
          return reply.code(404).send({ error: '投稿が見つからないか、削除する権限がありません' })
        return { deleted: true, id: request.params.id }
      },
    )
  }
}
