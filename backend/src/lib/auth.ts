import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { prisma } from './prisma.js'

export const appOrigin = process.env.APP_ORIGIN ?? 'http://localhost:5173'
export const googleReady = Boolean(
  process.env.GOOGLE_CLIENT_ID &&
  process.env.GOOGLE_CLIENT_SECRET &&
  process.env.BETTER_AUTH_SECRET,
)

export const auth = betterAuth({
  baseURL: appOrigin,
  trustedOrigins: [appOrigin],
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
