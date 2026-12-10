import { useEffect, useRef } from 'react'

export function LoadMore({
  loading,
  hasMore,
  error,
  onLoad,
  onRetry,
}: {
  loading: boolean
  hasMore: boolean
  error: string
  onLoad: () => void
  onRetry: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (loading || !hasMore || error) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoad()
      },
      { root: ref.current?.closest('.main-content') ?? null, rootMargin: '0px 0px 160px 0px' },
    )
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [loading, hasMore, error, onLoad])
  return (
    <div className="load-more" ref={ref}>
      {loading && <span className="loading-spinner" role="status" aria-label="読み込み中" />}
      {error && (
        <>
          <p role="alert">{error}</p>
          <button className="text-button" onClick={onRetry}>
            再試行
          </button>
        </>
      )}
    </div>
  )
}
