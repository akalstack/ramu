import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PROJECT_TILE_COLORS, projectTileColor } from '@ramu/shared/projectIcon'

const appearance = vi.hoisted(() => ({ value: 'dark' as 'dark' | 'light' }))
vi.mock('../src/appearance', () => ({ useResolvedAppearance: () => appearance.value }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/workspace/workspace', () => ({ onHostEvent: () => () => {} }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: (...key: unknown[]) => key, queryClient: {} }))

const { ProjectTile } = await import('../src/components/project-icon')

const render = (src: string | null, name = 'lion-parcel', size = 24) =>
  renderToStaticMarkup(createElement(ProjectTile, { name, src, size }))

const hex = (color: string) =>
  `rgb(${[1, 3, 5].map((index) => parseInt(color.slice(index, index + 2), 16)).join(', ')})`

it('draws a monogram in the color of the name, in the theme on screen', () => {
  const colors = PROJECT_TILE_COLORS[projectTileColor('lion-parcel')]!
  appearance.value = 'dark'
  const dark = render(null)
  expect(dark).toContain('>LP<')
  expect(dark).toMatch(new RegExp(`background:(${colors.dark.background}|${hex(colors.dark.background)})`))
  appearance.value = 'light'
  expect(render(null)).toMatch(new RegExp(`background:(${colors.light.background}|${hex(colors.light.background)})`))
})

it('reserves the box and keeps the monogram under an image until it loads', () => {
  const html = render('data:image/svg+xml;base64,PHN2Zy8+', 'ramu', 32)
  expect(html).toContain('width:32px')
  expect(html).toContain('height:32px')
  expect(html).toContain('>R<')
  expect(html).toMatch(/<img[^>]*src="data:image\/svg\+xml;base64,PHN2Zy8\+"/)
  expect(html).toMatch(/<img[^>]*opacity-0/)
  expect(html).toContain('aria-hidden="true"')
})
