import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PROJECT_TILE_COLORS, projectTileColor } from '@ramu/shared/projectIcon'

const appearance = vi.hoisted(() => ({ value: 'dark' as 'dark' | 'light' }))
vi.mock('../src/appearance', () => ({ useResolvedAppearance: () => appearance.value }))
const host = vi.hoisted(() => ({ id: 'local' }))
// What each host's reads hold: `projects.icons` per host, `projects.icon` per host and project.
const reads = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => host }))
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey, enabled = true }: { queryKey: unknown[]; enabled?: boolean }) => ({
    data: enabled ? reads.get(queryKey.slice(0, 3).join('|')) : undefined,
  }),
}))
vi.mock('../src/workspace/workspace', () => ({ onHostEvent: () => () => {} }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: (...key: unknown[]) => key, queryClient: {} }))

const { ProjectIcon, ProjectTile } = await import('../src/components/project-icon')
const cache = await import('../src/components/projectIconCache')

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

const B_ICON = 'data:image/png;base64,Qg=='
const drawIcon = (id: string) => {
  host.id = id
  return renderToStaticMarkup(createElement(ProjectIcon, { project: { id: 'p1', name: 'lion-parcel' }, size: 14 }))
}

it('a tile mounting on another host draws that host’s known icon on its first render, never the monogram', () => {
  cache.markPainted(B_ICON)
  cache.rememberProjectIcon('b', 'p1', B_ICON)
  // The header remounts for host B before B's icon list has been read in this window.
  const cold = drawIcon('b')
  expect(cold).toMatch(/<img[^>]*src="data:image\/png;base64,Qg=="[^>]*opacity-100/)
  expect(cold).not.toContain('>LP<')
  // With the list and image read, the same; host A's project of the same id is not given B's icon.
  reads.set('b|projects.icons', { p1: { source: 'detected', key: 'k1' } })
  reads.set('b|projects.icon|p1', { key: 'k1', src: B_ICON })
  expect(drawIcon('b')).not.toContain('>LP<')
  expect(drawIcon('a')).not.toContain(B_ICON)
})

it('keeps the drawn icon while a changed one is read, and drops it when the host says there is none', () => {
  cache.markPainted(B_ICON)
  cache.rememberProjectIcon('b', 'p1', B_ICON)
  reads.set('b|projects.icons', { p1: { source: 'custom', key: 'k2' } })
  reads.delete('b|projects.icon|p1')
  expect(drawIcon('b')).toContain(B_ICON)
  reads.set('b|projects.icons', { p1: { source: 'initials', key: '' } })
  const initials = drawIcon('b')
  expect(initials).toContain('>LP<')
  expect(initials).not.toContain('<img')
})
