import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_THEME, type RamuTheme } from '@ramu/shared/theme'
import { THEMEABLE_ICONS } from '@ramu/shared/themeIcons'

vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 })
const icons = await import('../src/icons')
const { keepBackdropImage } = await import('../src/theme/backdrop')
const { startTrial, endTrial } = await import('../src/theme/themes')

const SRC = join(import.meta.dirname, '../src')
function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (relative(SRC, path) !== 'components/ui') yield* sources(path)
    } else if (/\.tsx?$/.test(entry.name)) yield path
  }
}

const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>')}`

describe('themed icons', () => {
  it('routes every app icon through the themed icons', () => {
    const direct = [...sources(SRC)]
      .map((path) => relative(SRC, path))
      .filter((path) => path !== 'icons.tsx' && !path.startsWith('theme/ThemedIcon'))
      .filter((path) => readFileSync(join(SRC, path), 'utf8').includes("from 'lucide-react'"))
    expect(direct).toEqual([])
  })

  it('names only icons a theme can replace', () => {
    const names = Object.values(icons as Record<string, { displayName?: string }>).map((icon) => icon.displayName ?? '')
    expect(names.every((name) => (THEMEABLE_ICONS as readonly string[]).includes(name))).toBe(true)
  })

  it('draws the theme’s picture as an image, in the text color unless asked for its own colors', async () => {
    const id = await keepBackdropImage(svg)
    const theme: RamuTheme = {
      ...DEFAULT_THEME,
      id: 'iconic',
      icons: { Plus: { image: id, mode: 'shape' }, Search: { image: id, mode: 'color' } },
    }
    startTrial(theme)
    try {
      const plus = renderToStaticMarkup(createElement(icons.Plus, { size: 16, className: 'size-4' }))
      expect(plus).toContain('<image href="data:image/svg+xml;base64,')
      expect(plus).toContain('fill="currentColor"')
      expect(plus).toContain('class="lucide lucide-plus theme-icon size-4"')
      expect(plus).toContain('aria-hidden="true"')
      const search = renderToStaticMarkup(createElement(icons.Search, { 'aria-label': 'Search' }))
      expect(search).not.toContain('<mask')
      expect(search).not.toContain('aria-hidden')
      // An icon the theme does not replace stays the built-in one.
      expect(renderToStaticMarkup(createElement(icons.Archive))).not.toContain('<image')
    } finally {
      endTrial()
    }
    expect(renderToStaticMarkup(createElement(icons.Plus))).not.toContain('<image')
  })
})
