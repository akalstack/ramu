import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_THEME } from '@ramu/shared/theme'
import { readPluginFolder } from '../src/plugins/folder'
import { loadPluginTheme } from '../src/plugins/themes'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>'
const SVG_ID = createHash('sha256').update(SVG).digest('hex')

function plugin(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'ramu-plugin-theme-'))
  const all = { '.claude-plugin/plugin.json': JSON.stringify({ name: 'dusk', version: '1.0.0' }), ...files }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

const theme = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({ ...DEFAULT_THEME, id: 'dusk', name: 'Dusk', ...overrides })

describe('themes in a plugin', () => {
  it('lists each theme file and loads it with its pictures under an id of its own', async () => {
    const root = plugin({
      'themes/dusk.ramu-theme.json': theme({ icons: { Bell: { image: SVG_ID, mode: 'shape' } } }),
      [`themes/icons/${SVG_ID}.svg`]: SVG,
    })
    const read = readPluginFolder(root)
    expect(read.contents.themes).toEqual([{ id: 'dusk', name: 'Dusk', file: 'themes/dusk.ramu-theme.json' }])
    expect(read.contents.problems).toEqual([])
    const loaded = await loadPluginTheme(root, 'dusk', 'themes/dusk.ramu-theme.json')
    expect(loaded?.theme).toMatchObject({ id: 'dusk--dusk', name: 'Dusk', icons: { Bell: { image: SVG_ID } } })
    expect(loaded?.images[SVG_ID]).toMatch(/^data:image\/svg\+xml;base64,/)
  })

  it('names each problem with its file: bad JSON, unreadable colors and a missing or renamed picture', () => {
    const unreadable = structuredClone(DEFAULT_THEME.light)
    unreadable.colors.text = unreadable.colors.window
    const root = plugin({
      'themes/broken.ramu-theme.json': '{',
      'themes/faint.ramu-theme.json': theme({ id: 'faint', light: unreadable }),
      'themes/icons.ramu-theme.json': theme({
        id: 'icons',
        icons: { Bell: { image: SVG_ID, mode: 'shape' }, Archive: { image: 'a'.repeat(64), mode: 'shape' } },
      }),
      [`themes/icons/${SVG_ID}.svg`]: `${SVG} `,
    })
    const { contents } = readPluginFolder(root)
    const files = contents.problems.map((problem) => problem.file)
    expect(files).toContain('themes/broken.ramu-theme.json')
    expect(files).toContain('themes/faint.ramu-theme.json')
    expect(files).toContain(`themes/icons/${SVG_ID}.svg`)
    expect(contents.problems.some((problem) => problem.message.includes('a'.repeat(64)))).toBe(true)
  })

  it('does not load a theme whose colors are hard to read', async () => {
    const unreadable = structuredClone(DEFAULT_THEME.dark)
    unreadable.colors.text = unreadable.colors.window
    const root = plugin({ 'themes/faint.ramu-theme.json': theme({ dark: unreadable }) })
    expect(await loadPluginTheme(root, 'dusk', 'themes/faint.ramu-theme.json')).toBeNull()
  })
})
