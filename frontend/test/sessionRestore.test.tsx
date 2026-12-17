import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from '../src/App'
import { profileCacheKey } from '../src/lib/profileCache'

const user = {
  id: 'a',
  name: 'Alice',
  handle: 'alice',
  image: null,
  bio: '',
  details: '',
  detailImage: null,
  theme: 'dark',
  backgroundColor: '#101010',
  fontSizeLevel: 3,
}
const host = document.createElement('div')
const me = vi.fn<() => Promise<Response>>()
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/me') return me()
    if (url === '/api/auth-status') return Response.json({ googleReady: true })
    if (url === '/api/notifications/unread-count') return Response.json({ count: 0 })
    return Response.json([])
  })
  me.mockReset()
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  history.replaceState(null, '', '/home')
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

test('reopening a tab waits for verification before enabling posts or prompting for login', async () => {
  me.mockResolvedValueOnce(Response.json(user))
  await act(async () => root.render(<App />))
  expect(host.querySelector<HTMLInputElement>('#topic-title')?.disabled).toBe(false)
  act(() => root.unmount())
  root = createRoot(host)
  let respond!: (response: Response) => void
  me.mockReturnValueOnce(
    new Promise((resolve) => {
      respond = resolve
    }),
  )
  await act(async () => root.render(<App />))
  expect(host.querySelector('.account-button')?.textContent).toContain('Alice')
  expect(host.querySelector<HTMLInputElement>('#topic-title')?.disabled).toBe(true)
  expect(host.textContent).not.toContain('ログインしてください')
  await act(async () => respond(Response.json(user)))
  expect(host.querySelector<HTMLInputElement>('#topic-title')?.disabled).toBe(false)
  expect(me).toHaveBeenCalledTimes(2)
})

test('a temporary server error allows session recovery without signing in again', async () => {
  history.replaceState(null, '', '/profile')
  me.mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(
    Response.json(user),
  )
  await act(async () => root.render(<App />))
  expect(host.querySelector('.google-button')).toBeNull()
  const retry = host.querySelector<HTMLButtonElement>('[role="alert"] button')
  expect(retry).not.toBeNull()
  await act(async () => retry!.click())
  expect(host.querySelector('.profile-summary')?.textContent).toContain('Alice')
  expect(host.querySelector('[role="alert"]')).toBeNull()
})

test('an expired session removes the cached profile and shows login', async () => {
  history.replaceState(null, '', '/profile')
  localStorage.setItem(profileCacheKey, JSON.stringify(user))
  me.mockResolvedValueOnce(new Response(null, { status: 401 }))
  await act(async () => root.render(<App />))
  expect(localStorage.getItem(profileCacheKey)).toBeNull()
  expect(host.querySelector('.google-button')).not.toBeNull()
  expect(host.textContent).not.toContain('Alice')
})
