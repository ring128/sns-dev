export type Theme = 'dark' | 'light' | 'custom'
export type Appearance = { theme: Theme; backgroundColor: string; fontSizeLevel: number }
export type Viewer = Appearance & {
  id: string
  name: string
  handle: string
  image: string | null
  bio: string
  details: string
  detailImage: string | null
}
export type Topic = {
  id: number
  authorId?: string | null
  title: string
  createdMonth?: string
  tags?: string[]
  views?: number
  opinionCount?: number
  empathyCount?: number
}

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'same-origin', ...options })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(
      typeof data.error === 'string' ? data.error : '通信に失敗しました。もう一度お試しください',
    )
  }
  return response.json() as Promise<T>
}

export function jsonRequest(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}
