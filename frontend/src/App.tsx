import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { api, jsonRequest, type Appearance, type Topic, type Viewer } from './lib/api'
import { Avatar, Icon } from './components/Icons'
import { ProfileEditor } from './components/ProfileEditor'
import { AppearanceSettings } from './components/AppearanceSettings'
import { readAppearance, prefersLightText } from './lib/appearance'
import { Discussion } from './components/Discussion'
import { Activity } from './components/Activity'
import './App.css'

type Page = 'home' | 'trend' | 'settings' | 'profile' | 'notifications'
type ProfileView = 'overview' | 'details' | 'edit' | 'edit-details'

function TopicList({ topics, onOpen }: { topics: Topic[]; onOpen: (topic: Topic) => void }) {
  return (
    <ul className="topic-list">
      {topics.map((topic) => (
        <li key={topic.id} className="topic-card">
          <span className="topic-label">議題</span>
          <h2>
            <button className="topic-link" onClick={() => onOpen(topic)}>
              {topic.title}
            </button>
          </h2>
          <div className="topic-meta">
            <Icon name="message" />
            <span>意見を交わそう</span>
            {topic.createdAt && (
              <time dateTime={topic.createdAt}>
                {new Date(topic.createdAt).toLocaleDateString('ja-JP')}
              </time>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

function App() {
  const [selectedTopic, setSelectedTopic] = useState<Topic | null>(null)
  const [trends, setTrends] = useState<Topic[]>([])
  const [unread, setUnread] = useState(0)
  const [page, setPage] = useState<Page>('home')
  const [profileView, setProfileView] = useState<ProfileView>('overview')
  const [tab, setTab] = useState<'posts' | 'topics'>('posts')
  const [viewer, setViewer] = useState<Viewer | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [googleReady, setGoogleReady] = useState(false)
  const [topics, setTopics] = useState<Topic[]>([])
  const [ownTopics, setOwnTopics] = useState<Topic[]>([])
  const [topicsLoading, setTopicsLoading] = useState(true)
  const [appearance, setAppearance] = useState(readAppearance)
  const currentAppearance = useRef(appearance)
  const pendingAppearance = useRef<Appearance | null>(null)
  const savingAppearance = useRef(false)
  const [error, setError] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    if (!params.has('authError')) return ''
    return params.get('error') === 'access_denied'
      ? 'Googleログインがキャンセルされました。'
      : 'ログインが完了しませんでした。もう一度お試しください。'
  })
  const [submitting, setSubmitting] = useState(false)
  const [authBusy, setAuthBusy] = useState(false)
  const viewerId = viewer?.id

  useEffect(() => {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('authError')) return
    for (const key of ['authError', 'error', 'error_description']) url.searchParams.delete(key)
    window.history.replaceState(window.history.state, '', url)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    const { theme, backgroundColor, fontSizeLevel } = appearance
    root.dataset.theme = theme
    root.dataset.tone = prefersLightText(backgroundColor) ? 'dark' : 'light'
    root.style.setProperty('--custom-bg', backgroundColor)
    root.style.fontSize = 100 + (fontSizeLevel - 3) * 12.5 + '%'
    try {
      localStorage.setItem('theme', theme)
      localStorage.setItem('backgroundColor', backgroundColor)
      localStorage.setItem('fontSizeLevel', String(fontSizeLevel))
    } catch {
      /* Appearance still works without storage. */
    }
  }, [appearance])

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const status = await api<{ googleReady: boolean }>('/api/auth-status')
        if (active) setGoogleReady(status.googleReady)
        const response = await fetch('/api/me')
        if (response.ok) {
          const user = (await response.json()) as Viewer
          if (active) {
            setViewer(user)
            const { theme, backgroundColor, fontSizeLevel } = user
            currentAppearance.current = { theme, backgroundColor, fontSizeLevel }
            setAppearance(currentAppearance.current)
          }
        } else if (response.status !== 401) throw new Error('アカウントを読み込めませんでした')
      } catch {
        if (active) setError('サーバーに接続できませんでした')
      } finally {
        if (active) setSessionLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    api<Topic[]>('/api/topics')
      .then((data) => {
        if (active) setTopics(data)
      })
      .catch(() => {
        if (active) setError('議題を読み込めませんでした')
      })
      .finally(() => {
        if (active) setTopicsLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!viewerId) return
    let active = true
    api<Topic[]>('/api/me/topics')
      .then((data) => {
        if (active) setOwnTopics(data)
      })
      .catch(() => {
        if (active) setError('自分の議題を読み込めませんでした')
      })
    return () => {
      active = false
    }
  }, [viewerId])

  useEffect(() => {
    let active = true
    if (page === 'trend') {
      api<Topic[]>('/api/trends')
        .then((data) => {
          if (active) setTrends(data)
        })
        .catch(() => {
          if (active) setError('トレンドを読み込めませんでした')
        })
    }
    return () => {
      active = false
    }
  }, [page, selectedTopic])

  useEffect(() => {
    if (!viewerId) return
    let active = true
    async function refresh() {
      try {
        const items = await api<{ readAt: string | null }[]>('/api/notifications')
        if (active) setUnread(items.filter((item) => !item.readAt).length)
      } catch {
        /* The notification page displays request errors. */
      }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 30000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [viewerId, page])

  function navigate(next: Page) {
    setSelectedTopic(null)
    setPage(next)
    setProfileView('overview')
    setError('')
  }

  async function login() {
    setAuthBusy(true)
    setError('')
    try {
      const result = await api<{ url?: string }>(
        '/api/auth/sign-in/social',
        jsonRequest('POST', {
          provider: 'google',
          callbackURL: window.location.origin,
          errorCallbackURL: `${window.location.origin}/?authError=1`,
        }),
      )
      if (!result.url) throw new Error('ログインを開始できませんでした')
      window.location.assign(result.url)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'ログインに失敗しました')
      setAuthBusy(false)
    }
  }

  async function logout() {
    setAuthBusy(true)
    try {
      await api('/api/auth/sign-out', jsonRequest('POST', {}))
      setViewer(null)
      setUnread(0)
      setOwnTopics([])
      setPage('home')
      setProfileView('overview')
    } catch {
      setError('ログアウトできませんでした')
    } finally {
      setAuthBusy(false)
    }
  }

  async function submitTopic(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const title = String(new FormData(form).get('title') ?? '').trim()
    if (!title) {
      setError('議題を入力してください')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const topic = await api<Topic>('/api/topics', jsonRequest('POST', { title }))
      setTopics((items) => [topic, ...items])
      setOwnTopics((items) => [topic, ...items])
      form.reset()
    } catch (error) {
      setError(error instanceof Error ? error.message : '投稿できませんでした')
    } finally {
      setSubmitting(false)
    }
  }

  async function changeAppearance(patch: Partial<Appearance>) {
    const next = { ...currentAppearance.current, ...patch }
    currentAppearance.current = next
    setAppearance(next)
    if (!viewer) return
    // Keep drag updates responsive while writing only the latest pending selection.
    pendingAppearance.current = next
    if (savingAppearance.current) return
    savingAppearance.current = true
    setError('')
    try {
      while (pendingAppearance.current) {
        const selection = pendingAppearance.current
        pendingAppearance.current = null
        await api('/api/me', jsonRequest('PATCH', selection))
      }
    } catch {
      setError('外観設定を保存できませんでした。設定を選び直してください。')
    } finally {
      savingAppearance.current = false
    }
  }

  const titles = {
    home: 'ホーム',
    trend: 'トレンド',
    settings: '設定',
    profile: 'プロフィール',
    notifications: '通知',
  }
  const loginButton = (
    <button
      className="google-button"
      onClick={() => void login()}
      disabled={!googleReady || authBusy || sessionLoading}
    >
      <span className="google-g" aria-hidden="true">
        G
      </span>
      {authBusy ? '接続中…' : 'Googleでログイン'}
    </button>
  )

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <nav aria-label="メインメニュー">
          {(['home', 'trend', 'settings'] as const).map((item) => (
            <button
              key={item}
              onClick={() => navigate(item)}
              className={`nav-item ${page === item ? 'active' : ''}`}
              aria-current={page === item ? 'page' : undefined}
            >
              <span className={`nav-icon ${item}`}>
                <Icon name={item} />
              </span>
              <span>{titles[item]}</span>
            </button>
          ))}
          {viewer && (
            <button
              className={`nav-item ${page === 'notifications' ? 'active' : ''}`}
              onClick={() => navigate('notifications')}
              aria-current={page === 'notifications' ? 'page' : undefined}
            >
              <Icon name="message" />
              <span>通知{unread > 0 && `（${unread}）`}</span>
            </button>
          )}
        </nav>
        <div className="sidebar-account">
          {viewer ? (
            <button
              className={`account-button ${page === 'profile' ? 'selected' : ''}`}
              onClick={() => navigate('profile')}
              aria-label="自分のプロフィールを開く"
            >
              <Avatar image={viewer.image} />
              <span className="account-text">
                <strong>{viewer.name}</strong>
                <span>@{viewer.handle}</span>
              </span>
              <span className="account-more">•••</span>
            </button>
          ) : (
            <div className="sidebar-login">
              <p>{sessionLoading ? '読み込み中…' : 'あなたの視点を、ここから。'}</p>
              {loginButton}
            </div>
          )}
        </div>
      </aside>

      <main className="main-content">
        <header className="page-header">
          <h1>{titles[page]}</h1>
          <span className="header-caption">
            {page === 'home'
              ? 'ひとつの問いから、広がる視点。'
              : page === 'profile'
                ? 'あなたの視点と、これまでの問い。'
                : ''}
          </span>
        </header>
        {error && (
          <p className="error page-error" role="alert">
            {error}
          </p>
        )}

        {selectedTopic && (
          <Discussion
            key={selectedTopic.id}
            topic={selectedTopic}
            viewer={viewer}
            onBack={() => setSelectedTopic(null)}
          />
        )}
        {!selectedTopic && page === 'notifications' && viewer && (
          <Activity mode="notifications" onOpen={setSelectedTopic} onRead={() => setUnread(0)} />
        )}
        {!selectedTopic && page === 'home' && (
          <>
            <section className="composer">
              <Avatar image={viewer?.image} />
              <form onSubmit={submitTopic}>
                <label htmlFor="topic-title">今、どんなことを考えていますか？</label>
                <input
                  id="topic-title"
                  name="title"
                  maxLength={200}
                  required
                  placeholder="答えがひとつじゃない問いを。"
                  disabled={!viewer}
                />
                <div className="composer-bottom">
                  <span>
                    {viewer ? '一文の議題を、みんなに。' : '投稿するにはログインしてください'}
                  </span>
                  <button className="primary-button" disabled={!viewer || submitting}>
                    {submitting ? '投稿中…' : '議題を投稿'}
                  </button>
                </div>
              </form>
            </section>
            <div className="feed-heading">
              <h2>みんなの議題</h2>
              <span>新しい順</span>
            </div>
            {topicsLoading ? (
              <p className="empty-state">議題を読み込み中…</p>
            ) : topics.length ? (
              <TopicList topics={topics} onOpen={setSelectedTopic} />
            ) : (
              <div className="empty-state">
                <Icon name="message" />
                <h2>まだ、問いのない場所。</h2>
                <p>最初の議題を投稿してみませんか。</p>
              </div>
            )}
          </>
        )}

        {!selectedTopic && page === 'trend' && (
          <section>
            <p className="feed-heading">過去7日間に意見が多く投稿された議題</p>
            {trends.length ? (
              <TopicList topics={trends} onOpen={setSelectedTopic} />
            ) : (
              <p className="empty-state">まだトレンドの議題はありません。</p>
            )}
          </section>
        )}

        {page === 'settings' && (
          <div className="settings-page">
            <AppearanceSettings
              key={viewerId ?? 'guest'}
              appearance={appearance}
              disabled={sessionLoading}
              onChange={(patch) => void changeAppearance(patch)}
            />
            <section className="settings-section">
              <h2>アカウント</h2>
              {viewer ? (
                <>
                  <p>{viewer.name}としてログイン中</p>
                  <button
                    className="secondary-button"
                    onClick={() => void logout()}
                    disabled={authBusy}
                  >
                    ログアウト
                  </button>
                </>
              ) : (
                <>
                  {loginButton}
                  {!googleReady && <p className="subtle-note">Googleログインは設定中です。</p>}
                </>
              )}
            </section>
          </div>
        )}

        {!selectedTopic &&
          page === 'profile' &&
          (viewer ? (
            <>
              {profileView === 'edit' || profileView === 'edit-details' ? (
                <ProfileEditor
                  key={profileView}
                  viewer={viewer}
                  detail={profileView === 'edit-details'}
                  onSave={(user) => {
                    setViewer(user)
                    setProfileView(profileView === 'edit-details' ? 'details' : 'overview')
                  }}
                  onClose={() =>
                    setProfileView(profileView === 'edit-details' ? 'details' : 'overview')
                  }
                />
              ) : (
                <>
                  <section className="profile-summary">
                    <div className="profile-top">
                      <Avatar image={viewer.image} large />
                      <button className="secondary-button" onClick={() => setProfileView('edit')}>
                        プロフィールを編集
                      </button>
                    </div>
                    <h2>{viewer.name}</h2>
                    <p className="profile-handle">@{viewer.handle}</p>
                    <p className="profile-bio">{viewer.bio || 'bioはまだ設定されていません。'}</p>
                    <button
                      className="text-button detail-link"
                      onClick={() =>
                        setProfileView(profileView === 'details' ? 'overview' : 'details')
                      }
                    >
                      {profileView === 'details' ? 'プロフィールに戻る' : 'プロフィール詳細'}
                    </button>
                  </section>
                  {profileView === 'details' ? (
                    <section className="profile-details">
                      <div className="section-heading">
                        <h2>プロフィール詳細</h2>
                        <button
                          className="secondary-button"
                          onClick={() => setProfileView('edit-details')}
                        >
                          編集する
                        </button>
                      </div>
                      {viewer.detailImage && (
                        <img
                          className="detail-image"
                          src={viewer.detailImage}
                          alt={`${viewer.name}のプロフィール詳細`}
                        />
                      )}
                      <p>{viewer.details || '好きなことや、関心のあることを書いてみましょう。'}</p>
                    </section>
                  ) : (
                    <>
                      <div className="profile-tabs" role="tablist" aria-label="プロフィールの投稿">
                        <button
                          id="posts-tab"
                          role="tab"
                          aria-selected={tab === 'posts'}
                          aria-controls="profile-feed"
                          onClick={() => setTab('posts')}
                        >
                          投稿
                        </button>
                        <button
                          id="topics-tab"
                          role="tab"
                          aria-selected={tab === 'topics'}
                          aria-controls="profile-feed"
                          onClick={() => setTab('topics')}
                        >
                          議題
                        </button>
                        <span className={`tab-indicator ${tab}`} />
                      </div>
                      <section id="profile-feed" role="tabpanel" aria-labelledby={`${tab}-tab`}>
                        {tab === 'posts' ? (
                          <Activity mode="posts" onOpen={setSelectedTopic} />
                        ) : ownTopics.length ? (
                          <TopicList topics={ownTopics} onOpen={setSelectedTopic} />
                        ) : (
                          <div className="empty-state">
                            <Icon name="message" />
                            <h2>まだ議題がありません。</h2>
                            <p>ホームから最初の問いを投稿してみましょう。</p>
                          </div>
                        )}
                      </section>
                    </>
                  )}
                </>
              )}
            </>
          ) : (
            <section className="empty-state">
              <h2>あなたのプロフィール</h2>
              <p>Googleアカウントでログインしてはじめましょう。</p>
              {loginButton}
            </section>
          ))}
      </main>
    </div>
  )
}

export default App
