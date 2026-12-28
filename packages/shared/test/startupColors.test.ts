import { describe, expect, it } from 'vitest'
import { DEFAULT_THEME, type RamuTheme } from '../src/theme'
import { DEFAULT_STARTUP_COLORS, parseStartupColors, startupColorsOf } from '../src/startupColors'

const custom: RamuTheme = {
  ...DEFAULT_THEME,
  id: 'calm',
  name: 'Calm',
  dark: { ...DEFAULT_THEME.dark, colors: { ...DEFAULT_THEME.dark.colors, window: '#1a2b3c' } },
  light: { ...DEFAULT_THEME.light, colors: { ...DEFAULT_THEME.light.colors, window: '#fafaf0' } },
}

describe('startup colors', () => {
  it('starts Ramu Default on the window colors styles.css draws', () => {
    expect(startupColorsOf(DEFAULT_THEME)).toEqual({
      dark: { window: '#09090b', mark: '#ededf0', accent: '#9d90ff' },
      light: { window: '#f3f3f5', mark: '#111118', accent: '#5b47e6' },
    })
  })

  it('starts a custom theme on its own window color in each appearance', () => {
    const colors = startupColorsOf(custom)
    expect(colors.dark.window).toBe('#1a2b3c')
    expect(colors.light.window).toBe('#fafaf0')
  })

  it('reads back what was saved', () => {
    const saved = startupColorsOf(custom)
    expect(parseStartupColors(JSON.stringify(saved))).toEqual(saved)
  })

  it('falls back to Ramu Default for nothing saved, broken text or values that are not hex colors', () => {
    expect(parseStartupColors(null)).toEqual(DEFAULT_STARTUP_COLORS)
    expect(parseStartupColors('{not json')).toEqual(DEFAULT_STARTUP_COLORS)
    expect(
      parseStartupColors(JSON.stringify({ dark: { window: 'red; background: url(x)', mark: '#123456' } })),
    ).toEqual({ ...DEFAULT_STARTUP_COLORS, dark: { window: '#09090b', mark: '#123456', accent: '#9d90ff' } })
  })
})
