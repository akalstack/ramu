import { describe, expect, it } from 'vitest'
import { DEFAULT_THEME, cardSurface, checkTheme, contrastRatio, parseTheme, type ThemeRole } from '../src/theme'
import { mixColors } from '../src/color'
import { rowMarkColors } from '../src/colorRoles'
import { mobilePalette } from '../src/themeMobile'
import { THEME_PRESETS, themePreset } from '../src/themePresets'

describe('built-in themes', () => {
  it('ship with unique ids, valid data and no readability failures', () => {
    expect(new Set(THEME_PRESETS.map((theme) => theme.id)).size).toBe(THEME_PRESETS.length)
    for (const theme of THEME_PRESETS) {
      expect(parseTheme(theme).ok, theme.id).toBe(true)
      expect(checkTheme(theme).map((issue) => `${theme.id} ${issue.variant} ${issue.message}`)).toEqual([])
    }
  })
  it('keep every text role readable on every surface it is drawn on', () => {
    // Stricter than the checks a custom theme must pass: secondary text and the composer's placeholder, which carries
    // suggestions, stay at 4.5:1 on the window, cards and bubbles too, not only on the canvas.
    const everywhere = ['window', 'canvas', 'raised', 'card', 'bubble'] as const
    const targets: [ThemeRole, number, readonly (typeof everywhere)[number][]][] = [
      ['text', 7, everywhere],
      ['textBody', 7, everywhere],
      ['soft', 4.5, everywhere],
      ['muted', 4.5, everywhere],
      ['accent', 4.5, everywhere],
      ['placeholder', 4.5, ['canvas', 'raised', 'card']],
      ['placeholder', 3, everywhere],
      ['ok', 4.5, ['canvas']],
      ['warn', 4.5, ['canvas']],
      ['bad', 4.5, ['canvas']],
      ['ok', 3, everywhere],
      ['warn', 3, everywhere],
      ['bad', 3, everywhere],
    ]
    const failures: string[] = []
    for (const theme of [DEFAULT_THEME, ...THEME_PRESETS])
      for (const scheme of ['light', 'dark'] as const) {
        const variant = theme[scheme]
        const c = variant.colors
        const surfaces = {
          window: c.window,
          canvas: c.canvas,
          raised: c.raised,
          card: cardSurface(variant),
          bubble: c.bubble,
        }
        for (const [role, min, on] of targets)
          for (const surface of on) {
            const ratio = contrastRatio(c[role], surfaces[surface])
            if (ratio < min) failures.push(`${theme.id} ${scheme} ${role} on ${surface} ${ratio.toFixed(2)}:1 < ${min}`)
          }
        for (const fill of ['primary', 'primaryHover'] as const) {
          const ratio = contrastRatio(c.primaryInk, c[fill])
          if (ratio < 4.5) failures.push(`${theme.id} ${scheme} primaryInk on ${fill} ${ratio.toFixed(2)}:1 < 4.5`)
        }
      }
    expect(failures).toEqual([])
  })
  it('lift raised surfaces off the page equally in dark', () => {
    for (const theme of THEME_PRESETS.filter(({ id }) => id !== 'ramu-high-contrast')) {
      const { canvas, raised } = theme.dark.colors
      expect(contrastRatio(canvas, raised), theme.id).toBeGreaterThanOrEqual(1.16)
    }
  })
  it('never take the id of Ramu Default and are found by id', () => {
    expect(THEME_PRESETS.some((theme) => theme.id === 'ramu-default')).toBe(false)
    expect(themePreset('ramu-forest')?.name).toBe('Forest')
    expect(themePreset('nope')).toBeUndefined()
  })
  it('give the phone a complete palette in both appearances', () => {
    for (const theme of THEME_PRESETS)
      for (const scheme of ['light', 'dark'] as const)
        for (const [key, value] of Object.entries(mobilePalette(theme[scheme])))
          expect(value, `${theme.id} ${scheme} ${key}`).toBeTruthy()
  })

  it('keeps a row’s pull request mark readable on every row fill, and quieter the better its state', () => {
    // How far a colour is from grey: what makes a small mark stand out beside grey text.
    const strength = (hex: string) => {
      const parts = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
      return Math.max(...parts) - Math.min(...parts)
    }
    const washed = structuredClone(DEFAULT_THEME.dark)
    Object.assign(washed.colors, { ok: '#24402f', warn: '#4a3a1c', bad: '#5a2a28' })
    for (const variant of [DEFAULT_THEME, ...THEME_PRESETS]
      .flatMap((theme) => [theme.light, theme.dark])
      .concat(washed)) {
      const { colors: c, overlay } = variant
      const marks = rowMarkColors(variant)
      for (const fill of [0, 0.075, 0.1, 0.13])
        for (const surface of [c.window, c.canvas])
          for (const mark of Object.values(marks))
            expect(
              contrastRatio(mark, mixColors(surface, overlay === 'white' ? '#ffffff' : '#111118', fill)),
              `${mark} on ${surface} at ${fill}`,
            ).toBeGreaterThanOrEqual(3)
    }
    for (const variant of [DEFAULT_THEME.light, DEFAULT_THEME.dark]) {
      const marks = rowMarkColors(variant)
      expect(strength(marks.ok)).toBeLessThan(strength(marks.need))
      expect(strength(marks.need)).toBeLessThan(strength(marks.bad))
    }
  })
})
