import { createElement, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({
  useHostRuntime: () => ({ on: vi.fn(), terminals: { shellOf: vi.fn() } }),
  useRowStoreReader: () => () => null,
}))
vi.mock('../src/workspace/paneMotion', () => ({ paneFadeIn: vi.fn() }))
vi.mock('../src/workspace/panelMotion', () => ({ animatePanelChange: vi.fn() }))
import { useHandler, useSameFields } from '../src/lib/steadyProps'
import { useAgentsTab } from '../src/views/agent/hooks/useAgentsTab'

/** What a hook gives on each of a component's first three renders; state and refs last between them. */
function renders<T>(hook: (render: number) => T): T[] {
  const given: T[] = []
  const Component = () => {
    const [render, setRender] = useState(0)
    given.push(hook(render))
    if (render < 2) setRender(render + 1)
    return null
  }
  renderToStaticMarkup(createElement(Component))
  expect(given).toHaveLength(3)
  return given
}

it('keeps a handler the same function on every render, though it is written anew each time', () => {
  const given = renders((render) => useHandler(() => render))
  expect(new Set(given).size).toBe(1)
})

it('keeps an object of fields until one of them changes', () => {
  const [first, second, third] = renders((render) => useSameFields({ live: true, page: render < 2 ? 1 : 2 }))
  expect(second).toBe(first)
  expect(third).not.toBe(first)
})

it('gives every turn the same way to open a sub-agent, so a key typed draws none of them again', () => {
  const root = { current: null }
  const given = renders(() => useAgentsTab({ root, taskId: 't1', sessionId: 's1' }).open)
  expect(new Set(given).size).toBe(1)
})
