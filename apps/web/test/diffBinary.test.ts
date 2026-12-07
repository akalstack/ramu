import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
const { DiffBinaryView } = await import('../src/git/DiffBinary')

const before = { size: 2048, url: 'data:image/png;base64,YmVmb3Jl' }
const after = { size: 4096, url: 'data:image/png;base64,YWZ0ZXI=' }
const render = (path: string, binary: Parameters<typeof DiffBinaryView>[0]['binary'], split = true) =>
  renderToStaticMarkup(createElement(DiffBinaryView, { path, binary, split }))

it('shows a changed picture as Before and After side by side when split, stacked when inline', () => {
  const split = render('docs/shot-dark.png', { original: before, modified: after })
  expect(split).toContain('grid-flow-col')
  expect(split).toMatch(/Before.*src="data:image\/png;base64,YmVmb3Jl".*After.*src="data:image\/png;base64,YWZ0ZXI="/)
  expect(split).toMatch(/2(\.0)?\s?(kB|KB).*4(\.0)?\s?(kB|KB)/)
  expect(render('docs/shot-dark.png', { original: before, modified: after }, false)).not.toContain('grid-flow-col')
})

it('labels a picture with one side as added or deleted', () => {
  const added = render('shot.png', { original: null, modified: after })
  expect(added).toContain('Added')
  expect(added).not.toContain('Before')
  expect(added.match(/<img/g)).toHaveLength(1)
  expect(render('shot.png', { original: before, modified: null })).toContain('Deleted')
})

it('says another binary file is not shown, with its sizes, instead of drawing it', () => {
  const html = render('app.bin', { original: { size: 2048 }, modified: { size: 4096 } })
  expect(html).toContain('Binary file — not shown')
  expect(html).toMatch(/Before.*2(\.0)?\s?(kB|KB).*After.*4(\.0)?\s?(kB|KB)/)
  expect(html).not.toContain('<img')
})

it('says a picture over the preview limit is too large rather than drawing half of it', () => {
  const html = render('huge.png', { original: before, modified: { size: 50 * 1024 * 1024 } })
  expect(html).toContain('This picture is too large.')
  expect(html).not.toContain('<img')
})
