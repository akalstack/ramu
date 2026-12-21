import { beforeEach, expect, it, vi } from 'vitest'
import { SIDEBAR_WIDTH_RANGE } from '@ramu/shared/types'
import {
  dropRailFromSidebarWidth,
  parseSidebarWidth,
  readSize,
  seedSidebarWidth,
  SIDEBAR_WIDTH_KEY,
  writeSize,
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
  expect(stored.get(SIDEBAR_WIDTH_KEY)).toBe('252')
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
})

it('keeps a split size per computer: written device-wide, read from an older per-host save until then', () => {
  expect(readSize('workspace-v2.x', 30, 'a')).toBe(30)
  legacy.set('ramu.layout.workspace-v2.x', '42')
  expect(readSize('workspace-v2.x', 30, 'a')).toBe(42)
  writeSize('workspace-v2.x', 55)
  expect(stored.get('ramu.layout.workspace-v2.x')).toBe('55')
  // Another host reads the same value: it no longer depends on the host.
  expect(readSize('workspace-v2.x', 30, 'b')).toBe(55)
})
