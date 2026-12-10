import { useEffect, useId, useRef, useState } from 'react'
import { api } from '../lib/api'

export function PostMenu({
  kind,
  id,
  canDelete,
  onDeleted,
}: {
  kind: '議題' | '意見'
  id: number
  canDelete: boolean
  onDeleted: () => void | Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menuId = useId()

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

  async function remove() {
    const message =
      kind === '議題'
        ? 'この議題と、すべての意見・共感・通知を削除しますか？取り消しはできません。'
        : 'この意見と関連する共感・通知を削除しますか？取り消しはできません。'
    if (!canDelete || busy || !window.confirm(message)) return
    setBusy(true)
    setError('')
    try {
      await api('/api/' + (kind === '議題' ? 'topics' : 'opinions') + '/' + id, {
        method: 'DELETE',
      })
      await onDeleted()
      setOpen(false)
    } catch (error) {
      setError(error instanceof Error ? error.message : '削除できませんでした')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="post-tools" ref={root}>
      <button
        type="button"
        className="icon-button post-menu-trigger"
        ref={trigger}
        aria-label={kind + 'の操作'}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>
      {open && (
        <div className="post-menu" id={menuId}>
          <button
            type="button"
            className="delete-button"
            disabled={!canDelete || busy}
            onClick={() => void remove()}
          >
            {busy ? '削除中…' : '削除'}
          </button>
          {!canDelete && <small>削除できるのは自分の投稿だけです。</small>}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
