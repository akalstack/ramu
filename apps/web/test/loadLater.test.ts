import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('window', { requestIdleCallback: (run: () => void) => queueMicrotask(run) })
})
afterEach(() => vi.unstubAllGlobals())

const View = ({ name }: { name: string }) => createElement('p', null, name)

it('loads nothing before the app is on screen, then one piece at a time', async () => {
  const { loadLater, loadWaiting } = await import('../src/lib/loadLater')
  const order: string[] = []
  const piece = (name: string) => async () => {
    order.push(`${name} starts`)
    await Promise.resolve()
    order.push(`${name} is here`)
  }
  loadLater(piece('editor'))
  loadLater(piece('terminal'))
  expect(order).toEqual([])
  await loadWaiting()
  expect(order).toEqual(['editor starts', 'editor is here', 'terminal starts', 'terminal is here'])
})

it('goes on past a piece that cannot load', async () => {
  const { loadLater, loadWaiting } = await import('../src/lib/loadLater')
  const last = vi.fn(async () => {})
  loadLater(() => Promise.reject(new Error('gone')))
  loadLater(last)
  await loadWaiting()
  expect(last).toHaveBeenCalledOnce()
})

it('draws a view at once when its code is already here, and its fallback until then', async () => {
  const { deferredView, loadWaiting } = await import('../src/lib/loadLater')
  const Deferred = deferredView(async () => View, 'Loading')
  expect(renderToStaticMarkup(createElement(Deferred, { name: 'Diff' }))).toContain('Loading')
  await loadWaiting()
  expect(renderToStaticMarkup(createElement(Deferred, { name: 'Diff' }))).toBe('<p>Diff</p>')
})
