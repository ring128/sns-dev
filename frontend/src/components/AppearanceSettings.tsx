import { useState, type PointerEvent } from 'react'
import type { Appearance } from '../lib/api'

function hexToHsv(hex: string) {
  const [r, g, b] = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255)
  const value = Math.max(r, g, b)
  const delta = value - Math.min(r, g, b)
  let sector = 0
  if (delta && value === r) sector = (g - b) / delta
  else if (delta && value === g) sector = (b - r) / delta + 2
  else if (delta) sector = (r - g) / delta + 4
  return { hue: (sector * 60 + 360) % 360, saturation: value ? delta / value : 0, value }
}

type Hsv = ReturnType<typeof hexToHsv>

function hsvToHex({ hue, saturation, value }: Hsv) {
  const channel = (offset: number) => {
    const k = (offset + hue / 60) % 6
    const amount = value * (1 - saturation * Math.max(0, Math.min(k, 4 - k, 1)))
    return Math.round(amount * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return ('#' + channel(5) + channel(3) + channel(1)).toUpperCase()
}

function BackgroundPicker({ color, onChange }: { color: string; onChange: (hex: string) => void }) {
  const [hsv, setHsv] = useState(() => hexToHsv(color))
  const [code, setCode] = useState(color)
  function choose(next: Hsv) {
    const hex = hsvToHex(next)
    setHsv(next)
    setCode(hex)
    onChange(hex)
  }
  function pickPoint(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const clamp = (value: number) => Math.max(0, Math.min(1, value))
    choose({
      ...hsv,
      saturation: clamp((event.clientX - rect.left) / rect.width),
      value: 1 - clamp((event.clientY - rect.top) / rect.height),
    })
  }
  function editCode(raw: string) {
    setCode(raw)
    if (!/^#?[0-9a-f]{6}$/i.test(raw)) return
    const hex = '#' + raw.replace('#', '').toUpperCase()
    setCode(hex)
    setHsv(hexToHsv(hex))
    onChange(hex)
  }

  return (
    <div className="background-picker">
      <label htmlFor="background-code">背景色</label>
      <div
        className="color-plane"
        aria-hidden="true"
        style={{ backgroundColor: 'hsl(' + hsv.hue + ' 100% 50%)' }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          pickPoint(event)
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) pickPoint(event)
        }}
      >
        <i style={{ left: hsv.saturation * 100 + '%', top: (1 - hsv.value) * 100 + '%' }} />
      </div>
      <input
        type="range"
        className="hue-slider"
        aria-label="色相"
        min="0"
        max="360"
        value={Math.round(hsv.hue)}
        onChange={(event) => choose({ ...hsv, hue: event.target.valueAsNumber })}
      />
      <div className="color-code">
        <i style={{ backgroundColor: color }} aria-hidden="true" />
        <input
          id="background-code"
          aria-label="背景のカラーコード"
          value={code}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => editCode(event.target.value)}
          onBlur={() => setCode(color)}
        />
      </div>
    </div>
  )
}

const themes = { light: 'ライト', dark: 'ダーク', custom: 'カスタム' } as const
const sizes = ['小', 'やや小', '中', 'やや大', '大']

export function AppearanceSettings({
  appearance,
  onChange,
  disabled,
}: {
  appearance: Appearance
  onChange: (patch: Partial<Appearance>) => void
  disabled: boolean
}) {
  return (
    <fieldset className="settings-section appearance-settings" disabled={disabled}>
      <legend>外観</legend>
      <div className="theme-options" role="group" aria-label="背景テーマ">
        {(['light', 'dark', 'custom'] as const).map((theme) => {
          const selected = appearance.theme === theme
          return (
            <button
              key={theme}
              className={'theme-option' + (selected ? ' chosen' : '')}
              aria-pressed={selected}
              onClick={() => onChange({ theme })}
            >
              <span
                className={'theme-preview ' + theme}
                aria-hidden="true"
                style={
                  theme === 'custom' ? { backgroundColor: appearance.backgroundColor } : undefined
                }
              >
                <i />
                <i />
              </span>
              <span>
                {themes[theme]} <b aria-hidden="true">{selected && '✓'}</b>
              </span>
            </button>
          )
        })}
      </div>
      {appearance.theme === 'custom' && (
        <BackgroundPicker
          color={appearance.backgroundColor}
          onChange={(backgroundColor) => onChange({ backgroundColor })}
        />
      )}
      <div className="font-setting">
        <label htmlFor="font-size">文字サイズ</label>
        <div className="font-slider-row">
          <span className="font-sample-small" aria-hidden="true">
            Aa
          </span>
          <div className="font-slider">
            <div
              className="font-slider-track"
              aria-hidden="true"
              style={{
                background: `linear-gradient(to right, #2196ed ${(appearance.fontSizeLevel - 1) * 25}%, #91d0fa ${(appearance.fontSizeLevel - 1) * 25}%)`,
              }}
            >
              {[1, 2, 3, 4, 5].map((level) => (
                <i
                  key={level}
                  style={{
                    left: (level - 1) * 25 + '%',
                    background: level <= appearance.fontSizeLevel ? '#2196ed' : '#91d0fa',
                  }}
                />
              ))}
            </div>
            <input
              id="font-size"
              type="range"
              min="1"
              max="5"
              step="1"
              value={appearance.fontSizeLevel}
              aria-valuetext={sizes[appearance.fontSizeLevel - 1]}
              onChange={(event) => onChange({ fontSizeLevel: event.target.valueAsNumber })}
            />
          </div>
          <span className="font-sample-large" aria-hidden="true">
            Aa
          </span>
        </div>
      </div>
    </fieldset>
  )
}
