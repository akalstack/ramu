import { beforeEach, expect, it, vi } from 'vitest'
import { SIDEBAR_WIDTH_RANGE } from '@ramu/shared/types'
import { dropRailFromSidebarWidth, parseSidebarWidth, SIDEBAR_WIDTH_KEY } from '../src/workspace/panelLayout'

const stored = vi.hoisted(() => new Map<string, string>())
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    subscribe: () => () => {},
  },
}))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local' }))
vi.mock('../src/hostStorage', () => ({ clearOwnHostLayout() {}, hostStorageFor: () => null }))

beforeEach(() => stored.clear())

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
