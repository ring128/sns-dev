import { useEffect, useState, type SubmitEvent } from 'react'
import { api, jsonRequest, type Topic, type Viewer } from '../lib/api'
import { Avatar } from './Icons'

type Opinion = {
  id: number
  body: string
  createdAt: string
  empathyCount: number
  empathized: boolean
  author: { name: string; profile: { handle: string; avatar: string | null } | null }
}

export function Discussion({
  topic,
  viewer,
  onBack,
}: {
  topic: Topic
  viewer: Viewer | null
  onBack: () => void
}) {
  const [opinions, setOpinions] = useState<Opinion[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [body, setBody] = useState('')
  const [posting, setPosting] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    api<{ opinions: Opinion[] }>('/api/topics/' + topic.id + '/opinions')
      .then((data) => {
        if (active) setOpinions(data.opinions)
      })
      .catch((error) => {
        if (active) setError(error.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [topic.id, viewer?.id])

  async function post(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!body.trim()) return
    setPosting(true)
    setError('')
    try {
      await api('/api/topics/' + topic.id + '/opinions', jsonRequest('POST', { body }))
      setBody('')
      const data = await api<{ opinions: Opinion[] }>('/api/topics/' + topic.id + '/opinions')
      setOpinions(data.opinions)
    } catch (error) {
      setError(error instanceof Error ? error.message : '投稿できませんでした')
    } finally {
      setPosting(false)
    }
  }

  async function empathize(opinion: Opinion) {
    setBusy(opinion.id)
    setError('')
    try {
      const saved = await api<{ empathized: boolean; empathyCount: number }>(
        '/api/opinions/' + opinion.id + '/empathy',
        jsonRequest('PUT', { active: !opinion.empathized }),
      )
      setOpinions((items) =>
        items.map((item) => (item.id === opinion.id ? { ...item, ...saved } : item)),
      )
    } catch (error) {
      setError(error instanceof Error ? error.message : '共感を保存できませんでした')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="discussion">
      <button className="text-button" onClick={onBack}>
        一覧に戻る
      </button>
      <h2>{topic.title}</h2>
      <h3>意見</h3>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p>読み込み中…</p>
      ) : opinions.length === 0 ? (
        <p>まだ意見がありません。</p>
      ) : (
        <ul className="opinion-list">
          {opinions.map((opinion) => (
            <li key={opinion.id}>
              <div className="opinion-author">
                <Avatar image={opinion.author.profile?.avatar} />
                <strong>{opinion.author.name}</strong>
                <time dateTime={opinion.createdAt}>
                  {new Date(opinion.createdAt).toLocaleString('ja-JP')}
                </time>
              </div>
              <p className="opinion-body">{opinion.body}</p>
              <button
                className="secondary-button"
                aria-pressed={opinion.empathized}
                disabled={!viewer || busy !== null}
                onClick={() => void empathize(opinion)}
              >
                {opinion.empathized ? '共感済み' : '共感'} {opinion.empathyCount}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="opinion-form" onSubmit={post}>
        <label htmlFor="opinion-body">あなたの意見</label>
        <textarea
          id="opinion-body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          maxLength={2000}
          rows={4}
          required
          disabled={!viewer || posting}
          placeholder={
            viewer ? '意見を書く（2000文字まで）' : '意見を投稿するにはログインしてください'
          }
        />
        <button className="primary-button" disabled={!viewer || posting || !body.trim()}>
          {posting ? '投稿中…' : '意見を投稿'}
        </button>
      </form>
    </section>
  )
}
