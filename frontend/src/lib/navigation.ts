import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'

export function useNavigation(scroller: RefObject<HTMLElement | null>) {
  const [url, setUrl] = useState(() => {
    const initial = new URL(window.location.href)
    if (initial.pathname === '/') initial.pathname = '/home'
    return initial
  })
  const restoring = useRef(false)
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const background =
    /^\/[1-9]\d*$/.test(url.pathname) && typeof window.history.state?.background === 'string'
      ? new URL(window.history.state.background, window.location.origin)
      : null

  const saveScroll = useCallback(() => {
    window.history.replaceState(
      { ...window.history.state, scrollTop: scroller.current?.scrollTop ?? 0 },
      '',
    )
  }, [scroller])

  useLayoutEffect(() => {
    if (window.location.pathname === '/') {
      window.history.replaceState(window.history.state, '', '/home' + window.location.search)
    }
    window.history.scrollRestoration = 'manual'
    const restore = () => {
      if (scrollTimer.current) clearTimeout(scrollTimer.current)
      setUrl(new URL(window.location.href))
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const requested = Number(window.history.state?.scrollTop ?? 0)
    const target = Number.isFinite(requested) ? Math.max(0, requested) : 0
    restoring.current = true
    const observer = new ResizeObserver(() => restore())
    const stop = () => {
      restoring.current = false
      observer.disconnect()
    }
    const restore = () => {
      element.scrollTop = target
      if (element.scrollHeight - element.clientHeight >= target) stop()
    }
    const content = element.firstElementChild
    if (content) observer.observe(content)
    element.focus({ preventScroll: true })
    restore()
    element.addEventListener('wheel', stop, { passive: true })
    element.addEventListener('touchstart', stop, { passive: true })
    element.addEventListener('pointerdown', stop)
    element.addEventListener('keydown', stop)
    return () => {
      stop()
      element.removeEventListener('wheel', stop)
      element.removeEventListener('touchstart', stop)
      element.removeEventListener('pointerdown', stop)
      element.removeEventListener('keydown', stop)
    }
  }, [url, scroller])
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const record = () => {
      if (scrollTimer.current) clearTimeout(scrollTimer.current)
      if (!restoring.current) scrollTimer.current = setTimeout(saveScroll, 120)
    }
    element.addEventListener('scroll', record, { passive: true })
    return () => {
      element.removeEventListener('scroll', record)
      if (scrollTimer.current) clearTimeout(scrollTimer.current)
    }
  }, [scroller, saveScroll])
  function navigate(path: string, replace = false) {
    if (scrollTimer.current) clearTimeout(scrollTimer.current)
    saveScroll()
    const target = new URL(path, window.location.origin)
    const nextBackground = /^\/[1-9]\d*$/.test(target.pathname)
      ? (background ?? url).pathname + (background ?? url).search
      : undefined
    const state = { appNavigation: true, scrollTop: 0, background: nextBackground }
    if (replace) window.history.replaceState(state, '', path)
    else window.history.pushState(state, '', path)
    setUrl(new URL(window.location.href))
  }
  function back() {
    if (scrollTimer.current) clearTimeout(scrollTimer.current)
    saveScroll()
    if (window.history.state?.appNavigation) window.history.back()
    else navigate('/home')
  }
  return { url, background, navigate, back }
}
