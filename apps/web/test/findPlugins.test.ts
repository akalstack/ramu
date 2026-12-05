import { afterEach, expect, it, vi } from 'vitest'
import { findPlugins } from '../src/connectors/openToolSettings'

afterEach(() => vi.unstubAllGlobals())

it("opens Plugins narrowed to plugins that add tools, from Connectors' Find more", () => {
  vi.stubGlobal('window', new EventTarget())
  const seen: unknown[] = []
  window.addEventListener('ramu:settings', (event) => seen.push((event as CustomEvent).detail))
  window.addEventListener('ramu:tool-settings-target', (event) => seen.push((event as CustomEvent).detail))
  findPlugins('tools')
  expect(seen).toEqual([{ section: 'plugins' }, { section: 'plugins', kind: 'tools' }])
})
