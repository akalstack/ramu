import { beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_SIDEBAR_WIDTH, SIDEBAR_WIDTH_RANGE } from '@ramu/shared/types'
import {
  dropRailFromSidebarWidth,
  parseSidebarWidth,
  readPaneSize,
  formerSize,
  seedSidebarWidth,
  SIDEBAR_WIDTH_KEY,
  writePaneSize,
} from '../src/workspace/panelLayout'

const stored = vi.hoisted(() => new Map<string, string>())
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    subscribe: () => () => {},
  },
}))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local' }))
const legacy = vi.hoisted(() => new Map<string, string>())
vi.mock('../src/hostStorage', () => ({
  clearOwnHostLayout() {},
  hostStorageFor: () => ({ getItem: (key: string) => legacy.get(key) ?? null }),
}))

beforeEach(() => {
  stored.clear()
  legacy.clear()
})

it('takes the former rail out of a saved width once, keeping the list as wide as it was', () => {
  stored.set(SIDEBAR_WIDTH_KEY, '400')
  dropRailFromSidebarWidth()
  dropRailFromSidebarWidth()
  expect(stored.get(SIDEBAR_WIDTH_KEY)).toBe('348')
})

it('stays within the allowed range, and saves no width where none was stored', () => {
  stored.set(SIDEBAR_WIDTH_KEY, '260')
  dropRailFromSidebarWidth()
  expect(stored.get(SIDEBAR_WIDTH_KEY)).toBe('240')
  stored.clear()
  dropRailFromSidebarWidth()
  expect(stored.has(SIDEBAR_WIDTH_KEY)).toBe(false)
})

it('accepts only stored widths inside the sidebar range', () => {
  expect(parseSidebarWidth(String(SIDEBAR_WIDTH_RANGE[0]))).toBe(SIDEBAR_WIDTH_RANGE[0])
  expect(parseSidebarWidth(String(SIDEBAR_WIDTH_RANGE[1]))).toBe(SIDEBAR_WIDTH_RANGE[1])
  for (const raw of [null, '', 'wide', '1.5', String(SIDEBAR_WIDTH_RANGE[0] - 1), String(SIDEBAR_WIDTH_RANGE[1] + 1)])
    expect(parseSidebarWidth(raw), String(raw)).toBeNull()
})

it('seeds from a host preference only while no device width is stored, so switching hosts keeps the width', () => {
  expect(seedSidebarWidth(null, 320)).toBe(320)
  expect(seedSidebarWidth(null, SIDEBAR_WIDTH_RANGE[1] + 1)).toBeNull()
  expect(seedSidebarWidth(400, 320)).toBeNull()
  // A preference nobody changed leaves the sidebar automatic.
  expect(seedSidebarWidth(null, DEFAULT_SIDEBAR_WIDTH)).toBeNull()
})

it('reads a size an older version saved for one host, until one is saved for the computer', () => {
  legacy.set('ramu.layout.workspace-v2.x', '42')
  expect(formerSize('workspace-v2.x', 55, 'a')).toBe(42)
  stored.set('ramu.layout.workspace-v2.x', '60')
  expect(formerSize('workspace-v2.x', 55, 'b')).toBe(60)
  // The default it had then was no choice of the person's.
  stored.set('ramu.layout.workspace-v2.x', '55')
  expect(formerSize('workspace-v2.x', 55, 'a')).toBeNull()
})

it('keeps a dragged size for its own window size, and goes back to automatic there alone', () => {
  writePaneSize('tools-rail', 'large', 400)
  expect(readPaneSize('tools-rail', 'large', null)).toBe(400)
  expect(readPaneSize('tools-rail', 'medium', null)).toBeNull()
  // One saved before window sizes were told apart holds for each until it is changed there.
  expect(readPaneSize('tools-rail', 'medium', 300)).toBe(300)
  writePaneSize('tools-rail', 'medium', null)
  expect(readPaneSize('tools-rail', 'medium', 300)).toBeNull()
  expect(readPaneSize('tools-rail', 'large', 300)).toBe(400)
})
