import { afterEach, expect, it, vi } from 'vitest'
import { escapeContainers } from '../src/interactive/escapeContainers'

/** An ancestor as the function sees it, with what its styles would compute to. */
function ancestor(parentElement: unknown, contain = 'none', maskImage = 'none') {
  const attributes = new Set<string>()
  return {
    parentElement,
    contain,
    maskImage,
    attributes,
    setAttribute: (name: string) => attributes.add(name),
    removeAttribute: (name: string) => attributes.delete(name),
  }
}
afterEach(() => vi.unstubAllGlobals())

it('releases only the ancestors that would hold a full-screen card, and puts each one back', () => {
  const body = ancestor(null, 'content')
  const shell = ancestor(body)
  const viewport = ancestor(shell, 'content', 'linear-gradient(black, transparent)')
  const faded = ancestor(viewport, 'none', 'linear-gradient(black, transparent)')
  const plain = ancestor(faded)
  const row = ancestor(plain, 'content')
  vi.stubGlobal('document', { body })
  vi.stubGlobal('getComputedStyle', (element: unknown) => element)
  const restore = escapeContainers({ parentElement: row } as unknown as Element)
  const held = () => [row, plain, faded, viewport, shell, body].map((entry) => entry.attributes.size === 1)
  expect(held()).toEqual([true, false, true, true, false, false])
  restore()
  expect(held()).toEqual([false, false, false, false, false, false])
})
