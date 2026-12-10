import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { setSessionCookie } from 'better-auth/cookies'
import { multiSession } from 'better-auth/plugins'
import { prisma } from './prisma.js'

export const appOrigin = new URL(
  process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL || 'http://localhost:5173',
).origin
export const googleReady = Boolean(
  process.env.GOOGLE_CLIENT_ID &&
  process.env.GOOGLE_CLIENT_SECRET &&
  process.env.BETTER_AUTH_SECRET,
)

export const auth = betterAuth({
  baseURL: appOrigin,
  trustedOrigins: [appOrigin],
  onAPIError: { errorURL: `${appOrigin}/?authError=1` },
  plugins: [multiSession({ maximumSessions: 10 })],
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // Preserve sessions created before multi-session support when adding an account.
      if (ctx.path !== '/sign-in/social') return
      const session = await getSessionFromCtx(ctx)
      if (session) await setSessionCookie(ctx, session)
    }),
  },
  socialProviders: googleReady
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID!,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
          prompt: 'select_account',
        },
      }
    : {},
  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }), // Store authentication data in PostgreSQL
}) // Configure authentication
