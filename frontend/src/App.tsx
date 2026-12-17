import { Fragment, useEffect, useRef, useState, type SubmitEvent } from 'react'
import { api, jsonRequest, type Appearance, type Topic, type Viewer } from './lib/api'
import { Avatar, Icon } from './components/Icons'
import { ProfileEditor } from './components/ProfileEditor'
import { AppearanceSettings } from './components/AppearanceSettings'
import { readAppearance, prefersLightText } from './lib/appearance'
import { Discussion } from './components/Discussion'
import { Activity } from './components/Activity'
import { TopicList } from './components/TopicList'
import { useNavigation } from './lib/navigation'
import { useInfiniteList } from './lib/infiniteList'
import { LoadMore } from './components/LoadMore'
import { profileCacheKey, readProfileCache, writeProfileCache } from './lib/profileCache'
import { AccountMenu } from './components/AccountMenu'
import './App.css'

type Page = 'home' | 'trend' | 'settings' | 'profile' | 'notifications'
type ProfileView = 'overview' | 'details' | 'edit' | 'edit-details'

function App() {
  const contentRef = useRef<HTMLElement>(null)
  const { url, background, navigate: navigateUrl, back } = useNavigation(contentRef)
  const postId = /^\/[1-9]\d*$/.test(url.pathname) ? Number(url.pathname.slice(1)) : null
  const selectedTopic: Topic | null = postId ? { id: postId, title: '' } : null
  const page: Page = (
    ['trend', 'settings', 'profile', 'notifications'].includes(
      (background ?? url).pathname.slice(1),
    )
      ? (background ?? url).pathname.slice(1)
      : 'home'
  ) as Page
  const search = (background ?? url).searchParams.get('q') ?? ''
  const tag = (background ?? url).searchParams.get('tag') ?? ''
  const knownRoute =
    postId !== null ||
    ['/', '/home', '/trend', '/settings', '/profile', '/notifications'].includes(url.pathname)
  function openTopic(topic: Topic) {
    navigateUrl('/' + topic.id)
  }
  function searchTag(tag: string) {
    navigateUrl('/home?' + new URLSearchParams({ tag }))
  }
  const trendFeed = useInfiniteList<Topic>('/api/trends')
  const trends = trendFeed.items
  const [unread, setUnread] = useState(0)
  const [profileView, setProfileView] = useState<ProfileView>('overview')
  const [tab, setTab] = useState<'posts' | 'topics'>('posts')
  const [cachedProfile, setCachedProfile] = useState(readProfileCache)
  const [viewer, setViewer] = useState<Viewer | null>(null)
  const [sessionCheck, setSessionCheck] = useState<'pending' | 'resolved' | 'failed'>('pending')
  const [sessionAttempt, setSessionAttempt] = useState(0)
  const sessionHint =
    sessionCheck === 'pending'
      ? 'ログイン状態を確認中…'
      : sessionCheck === 'failed'
        ? 'ログイン状態を確認できません'
        : null
  const sessionVerification = useRef(0)
  const [sessionRevision, setSessionRevision] = useState(0)
  const [googleReady, setGoogleReady] = useState(false)
  const homeFeed = useInfiniteList<Topic>('/api/topics?' + new URLSearchParams({ q: search, tag }))
  const topics = homeFeed.items
  const topicsLoading = homeFeed.loading && topics.length === 0
  const [appearance, setAppearance] = useState(readAppearance)
  const currentAppearance = useRef(appearance)
  const pendingAppearance = useRef<Appearance | null>(null)
  const savingAppearance = useRef<number | null>(null)
  const [error, setError] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    if (!params.has('authError')) return ''
    return params.get('error') === 'access_denied'
      ? 'Googleログインがキャンセルされました。'
      : 'ログインが完了しませんでした。もう一度お試しください。'
  })
  const [submitting, setSubmitting] = useState(false)
  const [authBusy, setAuthBusy] = useState(false)
  const sidebarProfile = viewer ?? cachedProfile
  const viewerId = viewer?.id
  const ownFeed = useInfiniteList<Topic>(
    viewerId ? '/api/me/topics?user=' + encodeURIComponent(viewerId) : null,
  )
  const ownTopics = ownFeed.items
  const isCurrentSession = () => sessionRevision === sessionVerification.current

  function topicDeleted(topic: Topic) {
    if (!isCurrentSession()) return
    homeFeed.setItems((items) => items.filter((item) => item.id !== topic.id))
    trendFeed.setItems((items) => items.filter((item) => item.id !== topic.id))
    ownFeed.setItems((items) => items.filter((item) => item.id !== topic.id))
    if (postId === topic.id) navigateUrl('/home')
  }

  async function opinionDeleted() {
    if (!isCurrentSession()) return
    await Promise.all([homeFeed.refresh(), trendFeed.refresh(), ownFeed.refresh()])
  }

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
      const version = ++sessionVerification.current
      try {
        const response = await fetch('/api/me', { cache: 'no-store' })
        if (!active || version !== sessionVerification.current) return
        if (response.ok) {
          const user = (await response.json()) as Viewer
          if (!active || version !== sessionVerification.current) return
          setViewer(user)
          setSessionRevision(version)
          setCachedProfile(user)
          writeProfileCache(user)
          const { theme, backgroundColor, fontSizeLevel } = user
          currentAppearance.current = { theme, backgroundColor, fontSizeLevel }
          setAppearance(currentAppearance.current)
        } else if (response.status === 401) {
          setViewer(null)
          setSessionRevision(version)
          setCachedProfile(null)
          writeProfileCache(null)
        } else throw new Error('アカウントを読み込めませんでした')
        setSessionCheck('resolved')
      } catch {
        if (active && version === sessionVerification.current) setSessionCheck('failed')
      }
    }
    const synchronize = (event: StorageEvent) => {
      if (event.key !== profileCacheKey && event.key !== null) return
      setCachedProfile(readProfileCache())
      setViewer(null)
      setSessionCheck('pending')
      pendingAppearance.current = null
      setSubmitting(false)
      setUnread(0)
      void load()
    }
    window.addEventListener('storage', synchronize)
    void load()
    void api<{ googleReady: boolean }>('/api/auth-status')
      .then((status) => {
        if (active) setGoogleReady(status.googleReady)
      })
      .catch(() => {
        if (active) setGoogleReady(false)
      })
    return () => {
      active = false
      window.removeEventListener('storage', synchronize)
    }
  }, [sessionAttempt])

  useEffect(() => {
    if (!viewerId) return
    let active = true
    async function refresh() {
      const version = sessionVerification.current
      try {
        const data = await api<{ count: number }>('/api/notifications/unread-count')
        if (active && version === sessionVerification.current) setUnread(data.count)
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
    navigateUrl('/' + next)
    setProfileView('overview')
    setError('')
  }

  async function login() {
    pendingAppearance.current = null
    setAuthBusy(true)
    setError('')
    try {
      const result = await api<{ url?: string }>(
        '/api/auth/sign-in/social',
        jsonRequest('POST', {
          provider: 'google',
          callbackURL: window.location.href,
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
    pendingAppearance.current = null
    setError('')
    try {
      const result = await api<{ viewer: Viewer | null }>(
        '/api/accounts/logout',
        jsonRequest('POST', {}),
      )
      accountChanged(result.viewer)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'ログアウトできませんでした')
      setAuthBusy(false)
    }
  }

  async function selectAccount(id: string) {
    setAuthBusy(true)
    pendingAppearance.current = null
    setError('')
    try {
      const user = await api<Viewer>('/api/accounts/switch', jsonRequest('POST', { userId: id }))
      accountChanged(user)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'アカウントを切り替えられませんでした')
      setAuthBusy(false)
    }
  }

  function accountChanged(user: Viewer | null) {
    // Invalidate older session checks before updating the active account.
    sessionVerification.current++
    setSessionRevision(sessionVerification.current)
    setViewer(user)
    setCachedProfile(user)
    writeProfileCache(user)
    pendingAppearance.current = null
    if (user) {
      const { theme, backgroundColor, fontSizeLevel } = user
      currentAppearance.current = { theme, backgroundColor, fontSizeLevel }
      setAppearance(currentAppearance.current)
    }
    setUnread(0)
    setProfileView('overview')
    setTab('posts')
    setSessionCheck('resolved')
    setAuthBusy(false)
    setSubmitting(false)
    navigateUrl('/home', true)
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
    const version = sessionVerification.current
    setError('')
    try {
      const tags = String(new FormData(form).get('tags') ?? '')
        .split(/[\s,、]+/u)
        .filter(Boolean)
      const topic = await api<Topic>('/api/topics', jsonRequest('POST', { title, tags }))
      if (version !== sessionVerification.current) return
      if (
        (!search || topic.title.toLocaleLowerCase().includes(search.toLocaleLowerCase())) &&
        (!tag || topic.tags?.includes(tag.normalize('NFKC').replace(/^#/, '').toLocaleLowerCase()))
      ) {
        homeFeed.setItems((items) => [topic, ...items])
      }
      ownFeed.setItems((items) => [topic, ...items])
      form.reset()
    } catch (error) {
      if (version === sessionVerification.current)
        setError(error instanceof Error ? error.message : '投稿できませんでした')
    } finally {
      if (version === sessionVerification.current) setSubmitting(false)
    }
  }

  async function changeAppearance(patch: Partial<Appearance>) {
    const next = { ...currentAppearance.current, ...patch }
    currentAppearance.current = next
    setAppearance(next)
    if (!viewer) return
    // Keep drag updates responsive while writing only the latest pending selection.
    pendingAppearance.current = next
    const version = sessionVerification.current
    if (savingAppearance.current === version) return
    savingAppearance.current = version
    setError('')
    try {
      while (pendingAppearance.current && version === sessionVerification.current) {
        const selection = pendingAppearance.current
        pendingAppearance.current = null
        await api('/api/me', jsonRequest('PATCH', selection))
      }
    } catch {
      if (version === sessionVerification.current)
        setError('外観設定を保存できませんでした。設定を選び直してください。')
    } finally {
      if (savingAppearance.current === version) savingAppearance.current = null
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
      disabled={!googleReady || authBusy || !!sessionHint}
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
          <div
            className={`home-navigation${page === 'home' || page === 'profile' ? ' active' : ''}`}
          >
            <button
              className="home-profile-button nav-icon home"
              aria-label="自分のプロフィールを開く"
              aria-current={page === 'profile' ? 'page' : undefined}
              onClick={() => navigate('profile')}
              disabled={authBusy}
            >
              <Icon name="home" />
            </button>
            <button
              className="home-feed-button"
              aria-current={page === 'home' ? 'page' : undefined}
              onClick={() => navigate('home')}
              disabled={authBusy}
            >
              ホーム
            </button>
          </div>
          {(['trend', 'settings'] as const).map((item) => (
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
        <AccountMenu
          profile={sidebarProfile}
          viewerId={viewerId}
          busy={authBusy}
          sessionHint={sessionHint}
          googleReady={googleReady}
          onAdd={login}
          onSelect={selectAccount}
          onLogout={logout}
        />
      </aside>

      <main
        className="main-content"
        ref={contentRef}
        inert={authBusy}
        tabIndex={-1}
        aria-label="投稿・プロフィール・設定"
      >
        <div className="page-content">
          <Fragment key={sessionRevision}>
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
            {sessionCheck === 'failed' && (
              <div className="error page-error" role="alert">
                ログイン状態を確認できませんでした。
                <button
                  className="text-button"
                  onClick={() => {
                    setSessionCheck('pending')
                    setSessionAttempt((attempt) => attempt + 1)
                  }}
                >
                  再試行
                </button>
              </div>
            )}
            {error && (
              <p className="error page-error" role="alert">
                {error}
              </p>
            )}

            {!knownRoute && (
              <section className="empty-state">
                <h2>ページが見つかりません</h2>
                <button className="text-button" onClick={() => navigate('home')}>
                  ホームへ
                </button>
              </section>
            )}
            {selectedTopic && (
              <Discussion
                key={selectedTopic.id}
                topic={selectedTopic}
                viewer={viewer}
                sessionHint={sessionHint}
                onBack={back}
                onTag={searchTag}
                onTopicDeleted={topicDeleted}
                onOpinionDeleted={opinionDeleted}
              />
            )}
            {page === 'notifications' && viewer && (
              <div hidden={!!selectedTopic}>
                <Activity
                  mode="notifications"
                  onOpen={openTopic}
                  onRead={() => {
                    if (isCurrentSession()) setUnread(0)
                  }}
                  onOpinionDeleted={opinionDeleted}
                />
              </div>
            )}
            {knownRoute && page === 'home' && (
              <div hidden={!!selectedTopic}>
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
                    <label htmlFor="topic-tags">タグ（5個まで・空白またはカンマ区切り）</label>
                    <input
                      id="topic-tags"
                      name="tags"
                      maxLength={200}
                      disabled={!viewer}
                      placeholder="例：暮らし 哲学"
                    />
                    <div className="composer-bottom">
                      <span>
                        {viewer
                          ? '一文の議題を、みんなに。'
                          : (sessionHint ?? '投稿するにはログインしてください')}
                      </span>
                      <button className="primary-button" disabled={!viewer || submitting}>
                        {submitting ? '投稿中…' : '議題を投稿'}
                      </button>
                    </div>
                  </form>
                </section>
                <form
                  className="search-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const data = new FormData(event.currentTarget)
                    navigateUrl(
                      '/home?' +
                        new URLSearchParams({
                          q: String(data.get('q') ?? '').trim(),
                          tag: String(data.get('tag') ?? '').trim(),
                        }),
                    )
                  }}
                  key={search + ':' + tag}
                >
                  <label>
                    単語
                    <input
                      name="q"
                      defaultValue={search}
                      maxLength={200}
                      placeholder="議題を検索"
                    />
                  </label>
                  <label>
                    タグ
                    <input name="tag" defaultValue={tag} maxLength={40} placeholder="タグ名" />
                  </label>
                  <button className="secondary-button">検索</button>
                  {(search || tag) && (
                    <button type="button" className="text-button" onClick={() => navigate('home')}>
                      解除
                    </button>
                  )}
                </form>
                <div className="feed-heading">
                  <h2>みんなの議題</h2>
                  <span>新しい順</span>
                </div>
                {topicsLoading ? (
                  <LoadMore
                    loading={true}
                    hasMore={false}
                    error=""
                    onLoad={() => {}}
                    onRetry={() => {}}
                  />
                ) : topics.length ? (
                  <TopicList
                    topics={topics}
                    onOpen={openTopic}
                    onTag={searchTag}
                    viewerId={viewerId}
                    onDeleted={topicDeleted}
                  />
                ) : (
                  <div className="empty-state">
                    <Icon name="message" />
                    <h2>
                      {search || tag ? '一致する議題がありません。' : 'まだ議題がありません。'}
                    </h2>
                  </div>
                )}
                <LoadMore
                  loading={homeFeed.loading && topics.length > 0}
                  hasMore={!!homeFeed.next}
                  error={homeFeed.error}
                  onLoad={homeFeed.loadMore}
                  onRetry={homeFeed.retry}
                />
              </div>
            )}

            {page === 'trend' && (
              <section hidden={!!selectedTopic}>
                <p className="feed-heading">過去7日間に意見が多く投稿された議題</p>
                {trends.length ? (
                  <TopicList
                    topics={trends}
                    onOpen={openTopic}
                    onTag={searchTag}
                    viewerId={viewerId}
                    onDeleted={topicDeleted}
                  />
                ) : (
                  <p className="empty-state">まだトレンドの議題はありません。</p>
                )}
                <LoadMore
                  loading={trendFeed.loading}
                  hasMore={!!trendFeed.next}
                  error={trendFeed.error}
                  onLoad={trendFeed.loadMore}
                  onRetry={trendFeed.retry}
                />
              </section>
            )}

            {page === 'settings' && (
              <div className="settings-page">
                <AppearanceSettings
                  key={viewerId ?? 'guest'}
                  appearance={appearance}
                  disabled={!!sessionHint}
                  onChange={(patch) => void changeAppearance(patch)}
                />
                <section className="settings-section">
                  <h2>アカウント</h2>
                  {sessionHint ? (
                    <p>{sessionHint}</p>
                  ) : viewer ? (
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

            {page === 'profile' && (
              <div hidden={!!selectedTopic}>
                {sessionHint ? (
                  <p>{sessionHint}</p>
                ) : viewer ? (
                  <>
                    {profileView === 'edit' || profileView === 'edit-details' ? (
                      <ProfileEditor
                        key={profileView}
                        viewer={viewer}
                        detail={profileView === 'edit-details'}
                        onSave={(user) => {
                          if (!isCurrentSession()) return
                          setViewer(user)
                          setCachedProfile(user)
                          writeProfileCache(user)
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
                            <button
                              className="secondary-button"
                              onClick={() => setProfileView('edit')}
                            >
                              プロフィールを編集
                            </button>
                          </div>
                          <h2>{viewer.name}</h2>
                          <p className="profile-handle">@{viewer.handle}</p>
                          <p className="profile-bio">
                            {viewer.bio || 'bioはまだ設定されていません。'}
                          </p>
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
                            <p>
                              {viewer.details || '好きなことや、関心のあることを書いてみましょう。'}
                            </p>
                          </section>
                        ) : (
                          <>
                            <div
                              className="profile-tabs"
                              role="tablist"
                              aria-label="プロフィールの投稿"
                            >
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
                            <section
                              id="profile-feed"
                              role="tabpanel"
                              aria-labelledby={`${tab}-tab`}
                            >
                              {tab === 'posts' ? (
                                <Activity
                                  mode="posts"
                                  onOpen={openTopic}
                                  onOpinionDeleted={opinionDeleted}
                                />
                              ) : ownTopics.length ? (
                                <>
                                  <TopicList
                                    topics={ownTopics}
                                    onOpen={openTopic}
                                    onTag={searchTag}
                                    viewerId={viewerId}
                                    onDeleted={topicDeleted}
                                  />
                                  <LoadMore
                                    loading={ownFeed.loading}
                                    hasMore={!!ownFeed.next}
                                    error={ownFeed.error}
                                    onLoad={ownFeed.loadMore}
                                    onRetry={ownFeed.retry}
                                  />
                                </>
                              ) : (
                                <div className="empty-state">
                                  <Icon name="message" />
                                  <LoadMore
                                    loading={ownFeed.loading}
                                    hasMore={false}
                                    error={ownFeed.error}
                                    onLoad={ownFeed.loadMore}
                                    onRetry={ownFeed.retry}
                                  />
                                  {!ownFeed.loading && !ownFeed.error && (
                                    <h2>まだ議題がありません。</h2>
                                  )}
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
                )}
              </div>
            )}
          </Fragment>
        </div>
      </main>
      <div className="right-space" aria-hidden="true" />
    </div>
  )
}

export default App
