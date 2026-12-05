import { useLayoutEffect, useState } from 'react'

export function useNavigation() {
  const [url, setUrl] = useState(() => {
    const initial = new URL(window.location.href)
    if (initial.pathname === '/') initial.pathname = '/home'
    return initial
  })
  useLayoutEffect(() => {
    if (window.location.pathname === '/') {
      window.history.replaceState(window.history.state, '', '/home' + window.location.search)
    }
    window.history.scrollRestoration = 'manual'
    const restore = () => setUrl(new URL(window.location.href))
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])
  useLayoutEffect(() => {
    window.scrollTo(0, Number(window.history.state?.scrollY ?? 0))
  }, [url])
  function navigate(path: string) {
    window.history.replaceState({ ...window.history.state, scrollY: window.scrollY }, '')
    window.history.pushState({ appNavigation: true, scrollY: 0 }, '', path)
    setUrl(new URL(window.location.href))
  }
  function back() {
    if (window.history.state?.appNavigation) window.history.back()
    else navigate('/home')
  }
  return { url, navigate, back }
}
