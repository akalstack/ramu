import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DARK,
  DEFAULT_THEME,
  canonicalTheme,
  checkTheme,
  exportThemeFile,
  exportThemePackage,
  importThemeBytes,
  mixColors,
  parseTheme,
  themeDigest,
  type RamuTheme,
} from '../src/theme'
import {
  DEFAULT_BACKDROP,
  checkBackdrop,
  pageLayer,
  panelOver,
  parseBackdrop,
  readableBackdrop,
  sampleTones,
  type ThemeBackdrop,
} from '../src/themeBackdrop'
import { readGeneratedTheme, NO_LOCKED_ROLES } from '../src/themeGeneration'
import { isZip, readZip, writeZip } from '../src/zipStore'

const IMAGE = 'a'.repeat(64)
const picture: ThemeBackdrop = { ...DEFAULT_BACKDROP, image: IMAGE, tones: ['#101010', '#f0f0f0'] }
const withPicture = (backdrop: ThemeBackdrop = picture): RamuTheme => ({
  ...DEFAULT_THEME,
  id: 'pictured',
  backgrounds: { desktop: backdrop },
})

describe('theme backgrounds', () => {
  it('keeps the digest of a theme without backgrounds unchanged', async () => {
    expect(canonicalTheme(DEFAULT_THEME)).not.toContain('backgrounds')
    const parsed = parseTheme(JSON.parse(canonicalTheme(DEFAULT_THEME)))
    expect(parsed.ok && (await themeDigest(parsed.theme))).toBe(await themeDigest(DEFAULT_THEME))
  })

  it('clamps untrusted numbers and drops what cannot be shown', () => {
    const read = parseBackdrop(
      { source: 'image', image: IMAGE, blur: 999, dim: -1, focus: [2, 'x'], panels: { canvas: 0 }, fit: 'zoom' },
      'desktop',
    )
    expect(read).toMatchObject({ blur: 40, dim: 0, focus: [1, 0.5], fit: 'cover', panels: { canvas: 0.2 } })
    expect(parseBackdrop({ source: 'image' }, 'desktop')).toBeNull()
    expect(parseBackdrop({ source: 'image', image: '../etc/passwd' }, 'desktop')).toBeNull()
    // Only a desktop window can show what is behind it.
    expect(parseBackdrop({ source: 'window' }, 'phone')).toBeNull()
    expect(parseBackdrop({ source: 'window', image: IMAGE }, 'desktop')).toMatchObject({ source: 'window' })
  })

  it('keeps a background per form factor', () => {
    const parsed = parseTheme({
      ...JSON.parse(canonicalTheme(DEFAULT_THEME)),
      style: { font: 'Inter', iconShape: 'soft', logoTint: 'accent', codeFont: "x'; } body { color: red" },
      backgrounds: { desktop: { source: 'window' }, phone: { source: 'image', image: IMAGE } },
    })
    expect(parsed.ok && parsed.theme.backgrounds?.desktop?.source).toBe('window')
    expect(parsed.ok && parsed.theme.backgrounds?.phone?.image).toBe(IMAGE)
    // A font name that could escape its CSS value is dropped; the rest of the style stays.
    expect(parsed.ok && parsed.theme.style).toEqual({ font: 'Inter', iconShape: 'soft', logoTint: 'accent' })
  })

  it('flags see-through panels that make text unreadable, and raises them to the readable limit', () => {
    const faint = { ...picture, dim: 0, panels: { sidebar: 0.2, canvas: 0.2, code: 0.2 } }
    expect(checkBackdrop(DEFAULT_THEME.dark, 'dark', faint).length).toBeGreaterThan(0)
    // The stored choice is kept: drawing raises it, so the theme itself is not refused.
    expect(checkTheme(withPicture(faint))).toEqual([])
    const fixed = readableBackdrop(faint, DEFAULT_THEME.light, DEFAULT_THEME.dark)
    expect(checkBackdrop(DEFAULT_THEME.light, 'light', fixed)).toEqual([])
    expect(checkBackdrop(DEFAULT_THEME.dark, 'dark', fixed)).toEqual([])
    expect(fixed.panels.canvas).toBeLessThan(1)
    // A choice that already passes is left alone.
    expect(readableBackdrop(fixed, DEFAULT_THEME.light, DEFAULT_THEME.dark)).toEqual(fixed)
  })

  it('raises panels only as far as each appearance needs', () => {
    const dark = { ...picture, tones: ['#05070d', '#1a2238'] as [string, string], dim: 0 }
    const inDark = readableBackdrop(dark, DEFAULT_THEME.dark)
    const inLight = readableBackdrop(dark, DEFAULT_THEME.light)
    expect(inDark.panels.canvas).toBe(dark.panels.canvas)
    expect(inLight.panels.canvas).toBeGreaterThan(inDark.panels.canvas)
    expect(readableBackdrop(dark, DEFAULT_THEME.light, DEFAULT_THEME.dark)).toEqual(inLight)
  })

  it('treats a picture with unknown tones as spanning black to white', () => {
    const unknown = { ...picture, tones: undefined, dim: 0, panels: { sidebar: 0.5, canvas: 0.5, code: 0.5 } }
    const known = { ...unknown, tones: ['#0e0e10', '#202024'] as [string, string] }
    expect(checkBackdrop(DEFAULT_THEME.dark, 'dark', unknown).length).toBeGreaterThan(
      checkBackdrop(DEFAULT_THEME.dark, 'dark', known).length,
    )
  })

  it('samples the darkest and lightest colors without letting specks decide', () => {
    const pixels = new Uint8ClampedArray(100 * 4)
    for (let i = 0; i < 100; i++)
      pixels.set(i === 0 ? [0, 0, 0, 255] : i === 99 ? [255, 255, 255, 255] : [i, i, i, 255], i * 4)
    const [dark, light] = sampleTones(pixels)
    expect(dark).not.toBe('#000000')
    expect(light).not.toBe('#ffffff')
  })

  it('carries used pictures in a package and reads JSON files too', async () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
    const data = `data:image/png;base64,${btoa(String.fromCharCode(...png))}`
    const bytes = await exportThemePackage(withPicture(), { [IMAGE]: data, ['b'.repeat(64)]: data })
    expect(isZip(bytes)).toBe(true)
    expect(Object.keys(readZip(bytes, { maxEntries: 9, maxEntry: 1e6 })).sort()).toEqual([
      `pictures/${IMAGE}.png`,
      'theme.json',
    ])
    const imported = await importThemeBytes(bytes)
    expect(imported.ok && imported.images).toEqual({ [IMAGE]: data })
    expect(imported.ok && imported.theme.backgrounds?.desktop?.image).toBe(IMAGE)
    const json = await importThemeBytes(new TextEncoder().encode(await exportThemeFile(DEFAULT_THEME)))
    expect(json.ok && json.theme.id).toBe(DEFAULT_THEME.id)
  })

  it('refuses damaged, compressed or crowded packages', async () => {
    const bytes = await exportThemePackage(withPicture())
    const damaged = bytes.slice()
    damaged[40] = damaged[40]! ^ 0xff
    expect((await importThemeBytes(damaged)).ok).toBe(false)
    const compressed = bytes.slice()
    // The central directory's compression method of the only entry.
    const central = bytes.length - 22 - (46 + 'theme.json'.length)
    compressed[central + 10] = 8
    expect(await importThemeBytes(compressed)).toMatchObject({ ok: false })
    const crowded = writeZip(Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`f${i}`, new Uint8Array(1)])))
    expect(await importThemeBytes(crowded)).toMatchObject({
      ok: false,
      error: 'This theme package has too many files.',
    })
  })

  it('keeps the chosen background when a model redraws the colors', () => {
    const seed = withPicture()
    const reply = JSON.stringify({ name: 'Moss', light: DEFAULT_THEME.light, dark: DEFAULT_THEME.dark })
    const read = readGeneratedTheme(reply, seed, NO_LOCKED_ROLES, 'ai-1')
    expect(read.ok && read.theme.backgrounds).toEqual(seed.backgrounds)
  })
})

describe('phone page layer', () => {
  it('folds the window and work-area panels into one layer that looks the same over any tone', () => {
    const backdrop = { ...DEFAULT_BACKDROP, image: 'a'.repeat(64), dim: 0 }
    const layer = pageLayer(DEFAULT_DARK, backdrop)
    for (const tone of ['#000000', '#7f3a10', '#ffffff']) {
      const stacked = panelOver(DEFAULT_DARK, backdrop, 'canvas', tone)
      const folded = mixColors(tone, layer.color, layer.opacity)
      for (const shift of [16, 8, 0])
        expect(
          Math.abs(
            ((parseInt(stacked.slice(1), 16) >> shift) & 255) - ((parseInt(folded.slice(1), 16) >> shift) & 255),
          ),
        ).toBeLessThanOrEqual(1)
    }
  })
})
