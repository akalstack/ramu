import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  awayHosts,
  connectGrace,
  OFFLINE_AFTER_MS,
  offlineNotice,
  savedListText,
  type OfflineHost,
} from '../src/offlineHosts'

const t = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]))
const NOW = 1_800_000_000_000
const HOUR = 3_600_000
const host = (name: string, at?: number | null): OfflineHost => ({
  id: name,
  name,
  saved: at === undefined ? null : { at },
})
const line = (offline: OfflineHost[], total: number) => {
  const notice = offlineNotice(offline, total, t, NOW)
  return notice?.kind === 'line' ? [notice.text, notice.when].filter(Boolean).join(' · ') : notice
}

describe('the offline line', () => {
  it('says nothing while every host answers', () => {
    expect(line([], 3)).toBeNull()
  })

  it('names the one host that is offline, with when it was last read', () => {
    expect(line([host('Studio', NOW - 2 * HOUR)], 3)).toBe('Studio is offline · updated 2h ago')
    expect(line([host('Studio', NOW - 5_000)], 3)).toBe('Studio is offline · updated just now')
    // Kept by a version that did not record when.
    expect(line([host('Studio', null)], 3)).toBe('Studio is offline · showing saved lists')
  })

  it('stays one line for several, whose lists are of different ages', () => {
    expect(line([host('A', NOW - HOUR), host('B', NOW - 9 * HOUR), host('C')], 5)).toBe(
      '3 hosts offline · showing saved lists',
    )
  })

  it('says when the page itself last changed once every host is offline, and never All for the only one', () => {
    expect(line([host('A', NOW - 2 * HOUR), host('B', NOW - 50 * HOUR)], 2)).toBe('All hosts offline · updated 2h ago')
    expect(line([host('A', NOW - 50 * HOUR)], 1)).toBe('A is offline · updated 2d ago')
  })

  it('counts a host with nothing saved without naming it', () => {
    expect(line([host('A')], 3)).toBe('1 host offline')
    expect(line([host('A'), host('B')], 3)).toBe('2 hosts offline')
  })

  it('leaves it to the empty state when nothing at all is saved', () => {
    expect(offlineNotice([host('A')], 1, t, NOW)).toMatchObject({ kind: 'empty', title: 'A is offline' })
    expect(offlineNotice([host('A'), host('B')], 2, t, NOW)).toMatchObject({
      kind: 'empty',
      title: 'All hosts offline',
    })
  })

  it('says for each host in the opened list what the page still has of it', () => {
    expect(savedListText(null, t, NOW)).toBe('Nothing saved from it yet')
    expect(savedListText({ at: null }, t, NOW)).toBe('Showing its saved list')
    expect(savedListText({ at: NOW - 5 * 60_000 }, t, NOW)).toBe('Updated 5m ago')
  })
})

describe('the time a host has to answer', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('runs out once, by itself, and only for a host that did not answer', () => {
    const ended = vi.fn()
    const grace = connectGrace(ended)
    grace.begin('answers')
    grace.begin('off')
    vi.advanceTimersByTime(OFFLINE_AFTER_MS - 1)
    expect(grace.holds('off')).toBe(true)
    grace.end('answers')
    vi.advanceTimersByTime(OFFLINE_AFTER_MS)
    expect(ended.mock.calls).toEqual([['off']])
    expect(grace.holds('off')).toBe(false)
  })

  it('starts over on a wake or a new network, and ends for every host at once', () => {
    const ended = vi.fn()
    const grace = connectGrace(ended)
    grace.begin('a')
    vi.advanceTimersByTime(OFFLINE_AFTER_MS - 1)
    grace.begin('a')
    vi.advanceTimersByTime(OFFLINE_AFTER_MS - 1)
    expect(grace.holds('a')).toBe(true)
    grace.endAll()
    vi.advanceTimersByTime(OFFLINE_AFTER_MS)
    expect(ended).not.toHaveBeenCalled()
  })
})

describe('which hosts count as offline', () => {
  it('leaves out one that answers or is still connecting, by either app’s words', () => {
    const away = awayHosts([
      { id: 'a', status: 'connected' },
      { id: 'b', status: 'online' },
      { id: 'c', status: 'connecting' },
      { id: 'd', status: 'offline' },
      { id: 'e', status: 'paused' },
    ])
    expect([...away]).toEqual(['d', 'e'])
  })

  it('keeps an offline host while the person tries it again', () => {
    expect(awayHosts([{ id: 'a', status: 'connecting', again: true }]).has('a')).toBe(true)
  })
})
