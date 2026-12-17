import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Topic } from './api'

type ListState<T> = {
  key: string | null
  items: T[]
  next: string | null
  loading: boolean
  error: string
  topic: Topic | null
}

export function useInfiniteList<T extends { id: number }>(path: string | null) {
  const [state, setState] = useState<ListState<T>>({
    key: null,
    items: [],
    next: null,
    loading: false,
    error: '',
    topic: null,
  })
  const current = useRef(state)
  const generation = useRef(0)
  const busy = useRef(false)
  const activePath = useRef(path)
  useLayoutEffect(() => {
    current.current = state
    activePath.current = path
  }, [state, path])

  const requestPage = useCallback(
    async (key: string, cursor: string | null, replace: boolean, version: number) => {
      if (busy.current) return
      busy.current = true
      const query = new URL(key, window.location.origin)
      if (cursor) query.searchParams.set('cursor', cursor)
      return fetch(query.pathname + query.search, { credentials: 'same-origin' })
        .then(async (response) => {
          const data = await response.json()
          if (!response.ok) throw new Error(data.error ?? '読み込めませんでした')
          if (version !== generation.current || key !== activePath.current) return
          const items: T[] = Array.isArray(data) ? data : data.opinions
          setState((previous) => {
            const ids = new Set(previous.items.map((item) => item.id))
            return {
              key,
              items: replace
                ? items
                : [...previous.items, ...items.filter((item) => !ids.has(item.id))],
              next: response.headers.get('x-next-cursor'),
              topic: data.topic ?? previous.topic,
              loading: false,
              error: '',
            }
          })
        })
        .catch((error) => {
          if (version === generation.current && key === activePath.current) {
            setState((previous) => ({
              ...previous,
              key,
              loading: false,
              ...(replace ? { items: [], next: null, topic: null } : {}),
              error: error instanceof Error ? error.message : '読み込めませんでした',
            }))
          }
        })
        .finally(() => {
          if (version === generation.current) busy.current = false
        })
    },
    [],
  )

  useEffect(() => {
    const version = ++generation.current
    busy.current = false
    if (path) void requestPage(path, null, true, version)
    return () => {
      generation.current += 1
      busy.current = false
    }
  }, [path, requestPage])

  const loadMore = useCallback(() => {
    const value = current.current
    if (path && value.key === path && value.next && !value.error) {
      setState((previous) => ({ ...previous, loading: true, error: '' }))
      void requestPage(path, value.next, false, generation.current)
    }
  }, [path, requestPage])
  const retry = () => {
    setState((previous) => ({ ...previous, loading: true, error: '' }))
    if (path)
      void requestPage(
        path,
        current.current.next,
        current.current.items.length === 0,
        generation.current,
      )
  }
  const refresh = async () => {
    if (path !== activePath.current) return
    setState((previous) => ({ ...previous, loading: true, error: '' }))
    const version = ++generation.current
    busy.current = false
    if (path) await requestPage(path, null, true, version)
  }
  const setItems = (update: (items: T[]) => T[]) =>
    setState((previous) =>
      path === activePath.current && previous.key === path
        ? { ...previous, items: update(previous.items) }
        : previous,
    )
  const visible =
    state.key === path
      ? state
      : { items: [] as T[], next: null, loading: !!path, error: '', topic: null }
  return { ...visible, loadMore, retry, refresh, setItems }
}
