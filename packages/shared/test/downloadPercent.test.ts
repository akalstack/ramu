import { expect, it } from 'vitest'
import { downloadPercent } from '../src/updateView'

const release = { size: 200_000_000 } as never

it('the update button says how far a download got, as the host reports it', () => {
  expect(downloadPercent({ phase: 'downloading', downloadedBytes: 0, release })).toBe(0)
  expect(downloadPercent({ phase: 'downloading', downloadedBytes: 84_000_000, release })).toBe(42)
  // Never 100% before the release is checked and ready.
  expect(downloadPercent({ phase: 'downloading', downloadedBytes: 200_000_000, release })).toBe(99)
  // Before the host has said anything, or with no size known.
  expect(downloadPercent({ phase: 'available', downloadedBytes: 0, release })).toBeNull()
  expect(downloadPercent({ phase: 'downloading', downloadedBytes: 5, release: null })).toBeNull()
})
