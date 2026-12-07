import { afterEach, expect, it, vi } from 'vitest'
import { findPlugins, openToolSettings } from '../src/connectors/openToolSettings'

afterEach(() => vi.unstubAllGlobals())

const listen = () => {
  vi.stubGlobal('window', new EventTarget())
  const seen: unknown[] = []
  window.addEventListener('ramu:settings', (event) => seen.push((event as CustomEvent).detail))
  window.addEventListener('ramu:tool-settings-target', (event) => seen.push((event as CustomEvent).detail))
  return seen
}

it("opens Settings' Connectors and skills on Plugins narrowed to plugins that add tools, from Connectors' Find more", () => {
  const seen = listen()
  findPlugins('tools')
  expect(seen).toEqual([{ section: 'connectors' }, { section: 'plugins', kind: 'tools' }])
})

it('opens one Settings section for every tool page, on the tab a link names', () => {
  const seen = listen()
  openToolSettings('skills', 'review')
  openToolSettings('mcp')
  expect(seen).toEqual([
    { section: 'connectors' },
    { section: 'skills', item: 'review' },
    { section: 'connectors' },
    { section: 'mcp' },
  ])
})
