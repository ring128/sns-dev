import { useState, type ChangeEvent, type SubmitEvent } from 'react'
import { api, jsonRequest, type Viewer } from '../lib/api'
import { Avatar, Icon } from './Icons'

export function ProfileEditor({
  viewer,
  detail,
  onSave,
  onClose,
}: {
  viewer: Viewer
  detail: boolean
  onSave: (viewer: Viewer) => void
  onClose: () => void
}) {
  const [image, setImage] = useState<string | null>(detail ? viewer.detailImage : viewer.image)
  const [imageChanged, setImageChanged] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  function chooseImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 700_000) {
      setError('画像はPNG・JPEG・WebP形式、700KB以下にしてください')
      event.target.value = ''
      return
    }
    const reader = new FileReader()
    reader.onerror = () => setError('画像を読み込めませんでした')
    reader.onload = () => {
      setImage(String(reader.result))
      setImageChanged(true)
      setError('')
    }
    reader.readAsDataURL(file)
  }

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setSaving(true)
    setError('')
    const body = detail
      ? {
          details: String(data.get('details') ?? ''),
          ...(imageChanged ? { detailImage: image } : {}),
        }
      : {
          name: String(data.get('name') ?? '').trim(),
          handle: String(data.get('handle') ?? ''),
          bio: String(data.get('bio') ?? ''),
          ...(imageChanged ? { avatar: image } : {}),
        }
    try {
      onSave(await api<Viewer>('/api/me', jsonRequest('PATCH', body)))
    } catch (error) {
      setError(error instanceof Error ? error.message : '保存できませんでした')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="editor">
      <div className="section-heading">
        <h2>{detail ? 'プロフィール詳細を編集' : 'プロフィールを編集'}</h2>
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="編集を閉じる"
          disabled={saving}
        >
          <Icon name="close" />
        </button>
      </div>
      <form onSubmit={save}>
        {!detail && <Avatar image={image} large />}
        {detail && image && (
          <img className="detail-image" src={image} alt="プロフィール詳細のプレビュー" />
        )}
        <label className="image-picker">
          <Icon name="image" />
          {detail ? '詳細の画像を選ぶ' : 'アイコンを変更'}
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseImage} />
        </label>
        {image && (
          <button
            className="text-button"
            type="button"
            onClick={() => {
              setImage(null)
              setImageChanged(true)
            }}
          >
            {detail ? '画像を削除' : '元のアイコンに戻す'}
          </button>
        )}
        <small>PNG / JPEG / WebP・700KBまで</small>
        {detail ? (
          <label>
            プロフィール詳細
            <textarea
              name="details"
              defaultValue={viewer.details}
              maxLength={5000}
              rows={8}
              placeholder="もう少し、あなたのこと。"
            />
          </label>
        ) : (
          <>
            <label>
              名前
              <input name="name" defaultValue={viewer.name} required maxLength={50} />
            </label>
            <label>
              ID
              <div className="handle-input">
                <span>@</span>
                <input
                  name="handle"
                  defaultValue={viewer.handle}
                  required
                  pattern="[a-zA-Z0-9_]{3,30}"
                  maxLength={30}
                />
              </div>
              <small>半角英数字とアンダースコア・3〜30文字</small>
            </label>
            <label>
              bio
              <input
                name="bio"
                defaultValue={viewer.bio}
                maxLength={160}
                placeholder="あなたを表す一文。"
              />
            </label>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="secondary-button" onClick={onClose} disabled={saving}>
            キャンセル
          </button>
          <button className="primary-button" disabled={saving}>
            {saving ? '保存中…' : '保存する'}
          </button>
        </div>
      </form>
    </section>
  )
}
