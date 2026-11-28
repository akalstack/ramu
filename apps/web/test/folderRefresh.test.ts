import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createFolderRefresh } from '../src/sidebar/explorer/folderRefresh'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('reads each changed folder once for a burst of changes', () => {
  const read = vi.fn()
  const refresh = createFolderRefresh(read)
  for (let file = 0; file < 50; file++) refresh.changed('src')
  refresh.changed('')
  expect(read).not.toHaveBeenCalled()
  vi.advanceTimersByTime(150)
  expect(read.mock.calls).toEqual([['src'], ['']])
})

it('keeps reading while changes never stop', () => {
  const read = vi.fn()
  const refresh = createFolderRefresh(read)
  for (let at = 0; at < 600; at += 50) {
    refresh.changed('src')
    vi.advanceTimersByTime(50)
  }
  expect(read.mock.calls.length).toBeGreaterThanOrEqual(3)
})

it('reads what still waits when it stops, and nothing after', () => {
  const read = vi.fn()
  const refresh = createFolderRefresh(read)
  refresh.changed('src')
  refresh.stop()
  expect(read.mock.calls).toEqual([['src']])
  vi.advanceTimersByTime(1000)
  expect(read).toHaveBeenCalledTimes(1)
})
