import { useState } from 'react'
import { api, jsonRequest, type Topic } from '../lib/api'

import { useInfiniteList } from '../lib/infiniteList'
import { LoadMore } from './LoadMore'

type Post = { id: number; body: string; topic: Topic }
type Notice = {
  id: number
  kind: string
  readAt: string | null
  actor: { name: string }
  opinion: Post
}

export function Activity({
  mode,
  onOpen,
  onRead,
}: {
  mode: 'posts' | 'notifications'
  onOpen: (topic: Topic) => void
  onRead?: () => void
}) {
  const feed = useInfiniteList<Post | Notice>(
    mode === 'posts' ? '/api/me/opinions' : '/api/notifications',
  )
  const posts = feed.items as Post[]
  const notices = feed.items as Notice[]
  const loading = feed.loading && feed.items.length === 0
  const [error, setError] = useState('')
  async function markRead() {
    try {
      await api('/api/notifications/read', jsonRequest('POST', {}))
      feed.setItems((items) => items.map((item) => ({ ...item, readAt: new Date().toISOString() })))
      onRead?.()
    } catch {
      setError('既読にできませんでした')
    }
  }

  return (
    <section className="activity">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p>読み込み中…</p>
      ) : mode === 'posts' ? (
        posts.length ? (
          posts.map((post) => (
            <button key={post.id} className="activity-item" onClick={() => onOpen(post.topic)}>
              <small>{post.topic.title}</small>
              <p>{post.body}</p>
            </button>
          ))
        ) : (
          <p>まだ投稿した意見がありません。</p>
        )
      ) : (
        <>
          {notices.some((item) => !item.readAt) && (
            <button className="text-button" onClick={() => void markRead()}>
              すべて既読にする
            </button>
          )}
          {notices.length ? (
            notices.map((item) => (
              <button
                key={item.id}
                className="activity-item"
                onClick={() => onOpen(item.opinion.topic)}
              >
                <span>
                  {!item.readAt && '● '}
                  {item.actor.name}さんが
                  {item.kind === 'opinion'
                    ? 'あなたの議題に意見を投稿しました'
                    : 'あなたの意見に共感しました'}
                </span>
                <small>{item.opinion.topic.title}</small>
                <p>{item.opinion.body}</p>
              </button>
            ))
          ) : (
            <p>通知はありません。</p>
          )}
        </>
      )}
      <LoadMore
        loading={feed.loading}
        hasMore={!!feed.next}
        error={feed.error}
        onLoad={feed.loadMore}
        onRetry={feed.retry}
      />
    </section>
  )
}
