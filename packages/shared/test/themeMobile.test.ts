import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { sha256Hex } from '../src/sha256'
import {
  DEFAULT_DARK,
  DEFAULT_LIGHT,
  DEFAULT_THEME,
  canonicalTheme,
  cardSurface,
  mixColors,
  themeDigest,
} from '../src/theme'
import { mobilePalette } from '../src/themeMobile'

describe('theme on a phone', () => {
  it('computes the same digest without SubtleCrypto', async () => {
    for (const text of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), canonicalTheme(DEFAULT_THEME)])
      expect(sha256Hex(new TextEncoder().encode(text))).toBe(createHash('sha256').update(text).digest('hex'))
    expect(await themeDigest(DEFAULT_THEME)).toBe(sha256Hex(new TextEncoder().encode(canonicalTheme(DEFAULT_THEME))))
  })

  it('maps surfaces, text and status roles and derives fills from the overlay ink', () => {
    const dark = mobilePalette(DEFAULT_DARK)
    expect(dark).toMatchObject({
      window: '#09090b',
      surface: DEFAULT_DARK.colors.canvas,
      text: '#ededf0',
      text2: DEFAULT_DARK.colors.muted,
      text3: DEFAULT_DARK.colors.placeholder,
      run: DEFAULT_DARK.colors.accent,
      need: DEFAULT_DARK.colors.warn,
      ok: '#4cc77a',
      code: '#0c0c0f',
    })
    expect(dark.fill).toBe('rgba(255,255,255,0.06)')
    expect(dark.badWash).toBe('rgba(255,111,102,0.1)')
    const light = mobilePalette(DEFAULT_LIGHT)
    expect(light.fill).toBe('rgba(17,17,24,0.06)')
    expect(light.raised2).toBe(cardSurface(DEFAULT_LIGHT))
  })

  it('mixes colors between their ends', () => {
    expect(mixColors('#000000', '#ffffff', 0)).toBe('#000000')
    expect(mixColors('#000000', '#ffffff', 1)).toBe('#ffffff')
    expect(mixColors('#000000', '#ffffff', 0.5)).toBe('#808080')
  })
})
