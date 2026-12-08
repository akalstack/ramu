import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_THEME, type RamuTheme } from '@ramu/shared/theme'
import { DEFAULT_BACKDROP, checkBackdrop, type ThemeBackdrop } from '@ramu/shared/themeBackdrop'

vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 })
const { drawnBackdrop, keepBackdropImage } = await import('../src/theme/backdrop')
const { terminalTheme } = await import('../src/theme/terminalTheme')
const { editorColorsFor } = await import('../src/editor/editorTheme')

// A one-pixel PNG kept on this computer, so the background has its picture.
const IMAGE = await keepBackdropImage(
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
)
const themed = (desktop: ThemeBackdrop): RamuTheme => ({
  ...DEFAULT_THEME,
  id: 'pictured',
  name: 'Pictured',
  backgrounds: { desktop },
})
const picture: ThemeBackdrop = { ...DEFAULT_BACKDROP, image: IMAGE }

describe('drawing a theme background', () => {
  it('never draws panels below the readable limit, whatever the stored numbers say', () => {
    const faint = { ...picture, dim: 0, panels: { sidebar: 0.2, canvas: 0.2, code: 0.2 } }
    expect(checkBackdrop(DEFAULT_THEME.dark, 'dark', drawnBackdrop(themed(faint), 'dark')!)).toEqual([])
    expect(checkBackdrop(DEFAULT_THEME.light, 'light', drawnBackdrop(themed(faint), 'light')!)).toEqual([])
  })

  it('lets a dark picture show through the dark appearance even when the light one must cover it', () => {
    const dark = { ...picture, tones: ['#05070d', '#1a2238'] as [string, string], dim: 0 }
    const theme = themed(dark)
    const inDark = drawnBackdrop(theme, 'dark')!.panels
    const inLight = drawnBackdrop(theme, 'light')!.panels
    expect(inDark.canvas).toBeLessThan(inLight.canvas)
    expect(inDark.canvas).toBe(dark.panels.canvas)
  })

  it('shows solid colors until the picture is on this computer', () => {
    expect(drawnBackdrop(themed({ ...picture, image: 'c'.repeat(64) }), 'dark')).toBeNull()
  })

  it('shows solid colors when this window cannot let the desktop through', () => {
    expect(drawnBackdrop(themed({ ...DEFAULT_BACKDROP, source: 'window' }), 'dark')).toBeNull()
  })

  it('makes the terminal and editor let the background show', () => {
    const theme = themed(picture)
    const code = drawnBackdrop(theme, 'dark')!.panels.code
    const background = terminalTheme('dark', theme).background
    expect(background).toMatch(/^#[0-9a-f]{8}$/)
    expect(parseInt(background.slice(7), 16) / 255).toBeCloseTo(code, 1)
    expect(editorColorsFor(theme, 'dark')['editor.background']).toBe('#00000000')
    expect(terminalTheme('dark', { ...theme, backgrounds: undefined }).background).toBe(
      DEFAULT_THEME.dark.colors.codeBackground,
    )
  })
})
