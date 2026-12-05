import { useEffect, useRef, useState } from 'react'
import { api, jsonRequest } from './api'

export function useTopicViews<T extends HTMLElement>(topicId: number, initial = 0) {
  const ref = useRef<T>(null)
  const [views, setViews] = useState(initial)
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        api<{ views: number }>('/api/topics/' + topicId + '/views', jsonRequest('POST', {}))
          .then((data) => setViews((current) => Math.max(current, data.views)))
          .catch(() => {
            /* A failed counter request does not interrupt reading. */
          })
      }
    })
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [topicId])
  return { ref, views }
}
