import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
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
