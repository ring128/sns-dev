import type { Appearance } from './api'

export const defaultAppearance: Appearance = {
  theme: 'dark',
  backgroundColor: '#F8F5ED',
  fontSizeLevel: 3,
}

export function readAppearance(): Appearance {
  try {
    const theme = localStorage.getItem('theme')
    const color = localStorage.getItem('backgroundColor') ?? ''
    const size = Number(localStorage.getItem('fontSizeLevel'))
    return {
      theme: theme === 'light' || theme === 'custom' ? theme : 'dark',
      backgroundColor: /^#[\da-f]{6}$/i.test(color) ? color : defaultAppearance.backgroundColor,
      fontSizeLevel: Number.isInteger(size) && size >= 1 && size <= 5 ? size : 3,
    }
  } catch {
    return defaultAppearance
  }
}

// Compare the contrast of charcoal and ivory using linear sRGB luminance.
export function prefersLightText(color: string) {
  const linear = [1, 3, 5].map((offset) => {
    const channel = parseInt(color.slice(offset, offset + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
  return (0.94 + 0.05) / (luminance + 0.05) > (luminance + 0.05) / (0.012 + 0.05)
}
