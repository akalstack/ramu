import { describe, expect, it } from 'vitest'
import {
  DEFAULT_THEME,
  canonicalTheme,
  exportThemePackage,
  importThemeBytes,
  parseTheme,
  themeAssets,
  themeDigest,
} from '../src/theme'
import { THEMEABLE_ICONS, parseIcons } from '../src/themeIcons'
import { readZip } from '../src/zipStore'

const SVG_ID = 'd'.repeat(64)
const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>')}`

describe('theme icons', () => {
  it('keeps only known icon names and picture ids', () => {
    expect(
      parseIcons({
        Plus: { image: SVG_ID, mode: 'color' },
        Settings: { image: SVG_ID },
        NotAnIcon: { image: SVG_ID },
        Search: { image: 'javascript:alert(1)' },
      }),
    ).toEqual({ Plus: { image: SVG_ID, mode: 'color' }, Settings: { image: SVG_ID, mode: 'shape' } })
    expect(THEMEABLE_ICONS).toContain('PanelLeft')
  })

  it('leaves the digest of a theme without icons unchanged', async () => {
    const parsed = parseTheme({ ...JSON.parse(canonicalTheme(DEFAULT_THEME)), icons: {} })
    expect(parsed.ok && (await themeDigest(parsed.theme))).toBe(await themeDigest(DEFAULT_THEME))
  })

  it('carries icon pictures in a package, apart from background pictures', async () => {
    const theme = { ...DEFAULT_THEME, id: 'iconic', icons: { Plus: { image: SVG_ID, mode: 'shape' as const } } }
    expect(themeAssets(theme)).toEqual([SVG_ID])
    const bytes = await exportThemePackage(theme, { [SVG_ID]: svg })
    expect(Object.keys(readZip(bytes, { maxEntries: 9, maxEntry: 1e6 }))).toContain(`icons/${SVG_ID}.svg`)
    const imported = await importThemeBytes(bytes)
    expect(imported.ok && imported.images).toEqual({ [SVG_ID]: svg })
    expect(imported.ok && imported.theme.icons).toEqual(theme.icons)
  })
})
