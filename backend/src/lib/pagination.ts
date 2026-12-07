import type { FastifyReply } from 'fastify'

export const pageSize = 20
export const pageQuery = {
  type: 'object',
  properties: { cursor: { type: 'string', maxLength: 512 } },
}
export type PageQuery = { cursor?: string }
export type PageCursor = { id: number; at: string; score?: number; since?: string }

export function readCursor(value?: string): PageCursor | null {
  if (!value) return null
  try {
    const cursor = JSON.parse(Buffer.from(value, 'base64url').toString()) as PageCursor
    if (
      !Number.isSafeInteger(cursor.id) ||
      cursor.id < 1 ||
      cursor.id > 2147483647 ||
      typeof cursor.at !== 'string' ||
      !Number.isFinite(Date.parse(cursor.at)) ||
      (cursor.score !== undefined && (!Number.isSafeInteger(cursor.score) || cursor.score < 0)) ||
      (cursor.since !== undefined &&
        (typeof cursor.since !== 'string' || !Number.isFinite(Date.parse(cursor.since))))
    ) {
      throw new Error()
    }
    return cursor
  } catch {
    throw Object.assign(new Error('読み込み位置が不正です'), { statusCode: 400 })
  }
}

export function pageWhere(cursor: PageCursor | null, ascending = false) {
  if (!cursor) return {}
  const date = new Date(cursor.at)
  return ascending
    ? { OR: [{ createdAt: { gt: date } }, { createdAt: date, id: { gt: cursor.id } }] }
    : { OR: [{ createdAt: { lt: date } }, { createdAt: date, id: { lt: cursor.id } }] }
}

export function pageRows<T extends { id: number; createdAt: Date }>(
  rows: T[],
  reply: FastifyReply,
  extra: (row: T) => Partial<PageCursor> = () => ({}),
) {
  const items = rows.slice(0, pageSize)
  const last = items[items.length - 1]
  reply.header('Cache-Control', 'no-store')
  if (rows.length > pageSize && last) {
    reply.header(
      'X-Next-Cursor',
      Buffer.from(
        JSON.stringify({
          id: last.id,
          at: last.createdAt.toISOString(),
          ...extra(last),
        }),
      ).toString('base64url'),
    )
  }
  return items
}
