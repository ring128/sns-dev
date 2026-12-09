import type { Viewer } from './api'

export const profileCacheKey = 'sns.sidebar-profile.v1'
export type SidebarProfile = Pick<Viewer, 'id' | 'name' | 'handle' | 'image'>

export function readProfileCache(): SidebarProfile | null {
  try {
    const raw = localStorage.getItem(profileCacheKey)
    if (!raw || raw.length > 1_000_000) return null
    const value = JSON.parse(raw)
    if (!value || typeof value.id !== 'string' || !value.id ||
      typeof value.name !== 'string' || typeof value.handle !== 'string' ||
      !(value.image === null || typeof value.image === 'string')) return null
    return { id: value.id, name: value.name, handle: value.handle, image: value.image }
  } catch {
    return null
  }
}

export function writeProfileCache(profile: SidebarProfile | null) {
  try {
    if (!profile) {
      localStorage.removeItem(profileCacheKey)
      return
    }
    const value = JSON.stringify({ id: profile.id, name: profile.name, handle: profile.handle, image: profile.image })
    if (localStorage.getItem(profileCacheKey) !== value) localStorage.setItem(profileCacheKey, value)
  } catch {
    // Storage may be unavailable or full. Session verification still works.
  }
}
