import { describe, expect, it } from 'vitest'
import { isRefreshing, loadState, shouldShowSkeleton, SKELETON_DELAY_MS } from '../src/loadState'

describe('the loading rule', () => {
  it('shows known data at once, whatever is still loading or failing', () => {
    expect(loadState({ hasData: true, loading: true })).toBe('ready')
    expect(loadState({ hasData: true, loading: false, offline: true, error: true })).toBe('ready')
  })

  it('is a first load only while nothing is known and a read is on its way', () => {
    expect(loadState({ hasData: false, loading: true })).toBe('first-load')
    expect(loadState({ hasData: false, loading: false })).toBe('empty')
  })

  it('says why nothing could load: an unreachable source before the error it caused', () => {
    expect(loadState({ hasData: false, loading: true, offline: true, error: true })).toBe('offline')
    expect(loadState({ hasData: false, loading: true, error: true })).toBe('error')
  })

  it('refreshes known data in place and never calls a first load a refresh', () => {
    expect(isRefreshing({ hasData: true, loading: true })).toBe(true)
    expect(isRefreshing({ hasData: false, loading: true })).toBe(false)
    expect(isRefreshing({ hasData: true, loading: false })).toBe(false)
  })

  it('shows a skeleton only for a first load that has lasted about 300 ms', () => {
    expect(SKELETON_DELAY_MS).toBe(300)
    expect(shouldShowSkeleton('first-load', 0)).toBe(false)
    expect(shouldShowSkeleton('first-load', 299)).toBe(false)
    expect(shouldShowSkeleton('first-load', 300)).toBe(true)
    for (const state of ['ready', 'empty', 'offline', 'error'] as const)
      expect(shouldShowSkeleton(state, 10_000)).toBe(false)
  })
})
