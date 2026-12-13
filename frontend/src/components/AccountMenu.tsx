import { useEffect, useId, useRef, useState } from 'react'
import { api } from '../lib/api'
import type { SidebarProfile } from '../lib/profileCache'
import { Avatar } from './Icons'

type Account = SidebarProfile & { active: boolean }

export function AccountMenu({
  profile,
  viewerId,
  busy,
  sessionLoading,
  googleReady,
  onAdd,
  onSelect,
  onLogout,
}: {
  profile: SidebarProfile | null
  viewerId: string | undefined
  busy: boolean
  sessionLoading: boolean
  googleReady: boolean
  onAdd: () => Promise<void>
  onSelect: (id: string) => Promise<void>
  onLogout: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<{ key: string; accounts: Account[]; error: string } | null>(
    null,
  )
  const [retry, setRetry] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const requestKey = (viewerId ?? 'guest') + ':' + retry
  const accounts = result?.key === requestKey ? result.accounts : []
  const error = result?.key === requestKey ? result.error : ''
  const loading = open && result?.key !== requestKey

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    void api<Account[]>('/api/accounts', { cache: 'no-store', signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted) setResult({ key: requestKey, accounts: items, error: '' })
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setResult({
            key: requestKey,
            accounts: [],
            error: 'アカウント一覧を読み込めませんでした',
          })
      })
    return () => controller.abort()
  }, [open, requestKey])

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <div className="sidebar-account" ref={root}>
      {open && (
        <section
          className="account-menu"
          id={panelId}
          aria-label="アカウント一覧"
          aria-busy={busy || loading}
        >
          <h2>アカウント</h2>
          {loading ? (
            <p role="status">読み込み中…</p>
          ) : error ? (
            <div>
              <p className="error" role="alert">
                {error}
              </p>
              <button className="text-button" onClick={() => setRetry((value) => value + 1)}>
                再読み込み
              </button>
            </div>
          ) : accounts.length ? (
            <ul className="account-list">
              {accounts.map((account) => (
                <li key={account.id}>
                  <button
                    className="account-choice"
                    aria-pressed={account.active}
                    disabled={busy || account.active}
                    onClick={() => void onSelect(account.id).then(() => setOpen(false))}
                  >
                    <Avatar image={account.image} />
                    <span className="account-text">
                      <strong>{account.name}</strong>
                      <span>@{account.handle}</span>
                    </span>
                    {account.active && <span className="account-current">選択中</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>ログイン中のアカウントはありません。</p>
          )}
          <div className="account-menu-actions">
            <button
              disabled={
                busy ||
                sessionLoading ||
                loading ||
                !!error ||
                !googleReady ||
                accounts.length >= 10
              }
              onClick={() => void onAdd()}
            >
              アカウントを追加
            </button>
            {accounts.length >= 10 && <small>追加できるのは10アカウントまでです。</small>}
            {!googleReady && <small>Googleログインは設定中です。</small>}
            <button
              disabled={!viewerId || busy || sessionLoading}
              onClick={() => void onLogout().then(() => setOpen(false))}
            >
              ログアウト
            </button>
          </div>
        </section>
      )}
      <button
        className={`account-button${open ? ' selected' : ''}`}
        onClick={() => {
          if (!open) setResult(null)
          setOpen(!open)
        }}
        ref={trigger}
        aria-label="アカウントメニューを開く"
        aria-expanded={open}
        aria-controls={panelId}
      >
        <Avatar image={profile?.image} />
        <span className="account-text">
          <strong>{profile?.name ?? 'アカウント'}</strong>
          <span>
            {profile ? '@' + profile.handle : sessionLoading ? '確認中…' : 'ログイン・追加'}
          </span>
        </span>
        <span className="account-more" aria-hidden="true">
          •••
        </span>
      </button>
    </div>
  )
}
