import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { LoadMore } from '../src/components/LoadMore'
import { useInfiniteList } from '../src/lib/infiniteList'

function List({ path }: { path: string | null }) {
  const feed = useInfiniteList<{ id: number }>(path)
  return (
    <>
      <ul>
        {feed.items.map(({ id }) => (
          <li key={id}>{id}</li>
        ))}
      </ul>
      <LoadMore
        loading={feed.loading}
        hasMore={!!feed.next}
        error={feed.error}
        onLoad={feed.loadMore}
        onRetry={feed.retry}
      />
    </>
  )
}

const host = document.createElement('div')
let root: ReturnType<typeof createRoot>
const request = vi.fn<typeof fetch>()
let scrollToEnd: (() => void) | undefined
const spinner = () => host.querySelector('[role="status"]')
const rows = Array.from({ length: 20 }, (_, i) => ({ id: i + 1 }))

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', request.mockReset())
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        scrollToEnd = () => callback([{ isIntersecting: true }])
      }
      observe() {}
      disconnect() {
        scrollToEnd = undefined
      }
    },
  )
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

test('no request or spinner before an account is selected', async () => {
  await act(async () => root.render(<List path={null} />))
  expect(request).not.toHaveBeenCalled()
  expect(spinner()).toBeNull()
})

test.each([0, 20])('a final page of %i items ends loading and stops observation', async (count) => {
  let respond!: (response: Response) => void
  request.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      respond = resolve
    }),
  )
  await act(async () => root.render(<List path="/api/topics" />))
  expect(spinner()).not.toBeNull()
  await act(async () => respond(Response.json(rows.slice(0, count))))
  expect(host.querySelectorAll('li')).toHaveLength(count)
  expect(spinner()).toBeNull()
  expect(scrollToEnd).toBeUndefined()
  expect(request).toHaveBeenCalledTimes(1)
})

test('retry keeps previous rows, reuses the cursor and stops after the last page', async () => {
  request
    .mockResolvedValueOnce(Response.json(rows, { headers: { 'X-Next-Cursor': 'page2' } }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json([{ id: 20 }, { id: 21 }]))
  await act(async () => root.render(<List path="/api/topics?q=test" />))
  await act(async () => scrollToEnd!())
  expect(host.querySelectorAll('li')).toHaveLength(20)
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('offline')
  expect(spinner()).toBeNull()
  expect(scrollToEnd).toBeUndefined()
  await act(async () => host.querySelector('button')!.click())
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    '/api/topics?q=test',
    '/api/topics?q=test&cursor=page2',
    '/api/topics?q=test&cursor=page2',
  ])
  expect(host.querySelectorAll('li')).toHaveLength(21)
  expect(host.querySelector('li:last-child')?.textContent).toBe('21')
  expect(host.querySelector('[role="alert"]')).toBeNull()
  expect(spinner()).toBeNull()
  expect(scrollToEnd).toBeUndefined()
})
