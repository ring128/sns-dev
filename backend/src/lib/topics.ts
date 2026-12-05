import { prisma } from './prisma.js'
import { Prisma } from '../generated/prisma/client.js'

export function normalizeTag(tag: string) {
  return tag.normalize('NFKC').trim().replace(/^#/, '').toLocaleLowerCase('ja-JP')
}

export function publicTopic<T extends { createdAt: Date }>(topic: T) {
  const { createdAt, ...data } = topic
  return { ...data, createdMonth: createdAt.toISOString().slice(0, 7) }
}

export async function topicSummaries<T extends { id: number; createdAt: Date }>(topics: T[]) {
  if (!topics.length) return []
  const counts = await prisma.$queryRaw<
    { topicId: number; opinionCount: bigint; empathyCount: bigint }[]
  >(
    Prisma.sql`SELECT o."topicId", COUNT(DISTINCT o.id) AS "opinionCount",
      COUNT(e."userId") AS "empathyCount" FROM "Opinion" o
      LEFT JOIN "Empathy" e ON e."opinionId" = o.id
      WHERE o."topicId" IN (${Prisma.join(topics.map((topic) => topic.id))})
      GROUP BY o."topicId"`,
  )
  const byId = new Map(counts.map((count) => [count.topicId, count]))
  return topics.map((topic) => ({
    ...publicTopic(topic),
    opinionCount: Number(byId.get(topic.id)?.opinionCount ?? 0),
    empathyCount: Number(byId.get(topic.id)?.empathyCount ?? 0),
  }))
}
