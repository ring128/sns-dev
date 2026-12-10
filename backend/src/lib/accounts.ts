import type { FastifyInstance, FastifyReply } from 'fastify'
import { fromNodeHeaders } from 'better-auth/node'
import { auth, appOrigin } from './auth.js'
import { getViewer } from './profile.js'

function forwardCookies(response: Response, reply: FastifyReply) {
  const cookies = response.headers.getSetCookie()
  if (cookies.length) reply.header('set-cookie', cookies)
}

export function registerAccounts(app: FastifyInstance) {
  app.get('/api/accounts', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    const headers = fromNodeHeaders(request.headers)
    const [current, remembered] = await Promise.all([
      auth.api.getSession({ headers }),
      auth.api.listDeviceSessions({ headers }),
    ])
    // Existing logins remain visible until the next OAuth sign-in remembers them.
    const sessions =
      current && !remembered.some((item) => item.user.id === current.user.id)
        ? [current, ...remembered]
        : remembered
    const ids = [...new Set(sessions.map((item) => item.user.id))]
    return Promise.all(
      ids.map(async (id) => {
        const { name, handle, image } = await getViewer(id)
        return { id, name, handle, image, active: id === current?.user.id }
      }),
    )
  })

  app.post<{ Body: { userId: string } }>(
    '/api/accounts/switch',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['userId'],
          properties: { userId: { type: 'string', minLength: 1, maxLength: 128 } },
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store')
      if (request.headers.origin !== appOrigin)
        return reply.code(403).send({ error: '送信元が不正です' })
      const headers = fromNodeHeaders(request.headers)
      const sessions = await auth.api.listDeviceSessions({ headers })
      const target = sessions.find((item) => item.user.id === request.body.userId)
      if (!target) return reply.code(401).send({ error: 'このアカウントには再ログインが必要です' })
      const response = await auth.api.setActiveSession({
        headers,
        body: { sessionToken: target.session.token },
        asResponse: true,
      })
      forwardCookies(response, reply)
      if (!response.ok)
        return reply.code(401).send({ error: 'アカウントを切り替えられませんでした' })
      return getViewer(target.user.id)
    },
  )

  app.post('/api/accounts/logout', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (request.headers.origin !== appOrigin)
      return reply.code(403).send({ error: '送信元が不正です' })
    const headers = fromNodeHeaders(request.headers)
    const current = await auth.api.getSession({ headers })
    if (!current) return reply.code(401).send({ error: 'ログインしていません' })
    const sessions = await auth.api.listDeviceSessions({ headers })
    const remembered = sessions.some((item) => item.session.token === current.session.token)
    if (!remembered && sessions.length)
      return reply
        .code(409)
        .send({ error: '現在のアカウントをGoogleで再認証してからログアウトしてください' })
    const response = remembered
      ? await auth.api.revokeDeviceSession({
          headers,
          body: { sessionToken: current.session.token },
          asResponse: true,
        })
      : await auth.api.signOut({ headers, asResponse: true })
    forwardCookies(response, reply)
    if (!response.ok) return reply.code(401).send({ error: 'ログアウトできませんでした' })
    const next = sessions.find((item) => item.user.id !== current.user.id)
    return { viewer: next ? await getViewer(next.user.id) : null }
  })
}
