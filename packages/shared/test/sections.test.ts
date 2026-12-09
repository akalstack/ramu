import { describe, expect, it } from 'vitest'
import {
  RAIL_SECTIONS,
  SECTIONS,
  newActionOf,
  railBadges,
  sectionForDigit,
  sectionOf,
  sectionSidebar,
  showsThread,
} from '../src/sections'
import { needsYouThreadKeys, pullRequestsWaitingElsewhere } from '../src/countBadges'
import { GLOBAL_PAGES } from '../src/types/ui'
import type { MergedPullRequestRow } from '../src/pullRequests'

describe('sections', () => {
  it('orders the rail: work on top, Usage at the foot', () => {
    expect([...RAIL_SECTIONS]).toEqual(['ramu', 'threads', 'needs-you', 'pulls', 'issues', 'routines', 'artifacts'])
    expect(SECTIONS.slice(-2)).toEqual(['customize', 'usage'])
  })

  it('maps every saved sidebar value to its section', () => {
    for (const sidebar of ['projects', 'explorer', 'search', 'scm', 'work'] as const)
      expect(sectionOf(sidebar)).toBe('threads')
    for (const page of GLOBAL_PAGES.filter((page) => page !== 'work')) expect(sectionOf(page)).toBe(page)
  })

  it('opens Threads on its thread list and every other section on itself', () => {
    expect(sectionSidebar('threads')).toBe('projects')
    expect(sectionSidebar('pulls')).toBe('pulls')
    // Every section the rail opens is a sidebar value the host accepts and restores.
    for (const section of SECTIONS) expect(['projects', ...GLOBAL_PAGES]).toContain(sectionSidebar(section))
  })

  it('shows a thread in the center in Threads, for Needs you’s request and when opened from Ramu', () => {
    expect(showsThread({ sidebar: 'projects', activeTaskId: 't' }, false)).toBe(true)
    expect(showsThread({ sidebar: 'projects', activeTaskId: null }, true)).toBe(true)
    expect(showsThread({ sidebar: 'projects', activeTaskId: null }, false)).toBe(false)
    expect(showsThread({ sidebar: 'work', activeTaskId: 't' }, false)).toBe(false)
    expect(showsThread({ sidebar: 'needs-you', activeTaskId: 't' }, false)).toBe(true)
    expect(showsThread({ sidebar: 'needs-you', activeTaskId: null }, false)).toBe(false)
    expect(showsThread({ sidebar: 'pulls', activeTaskId: 't' }, false)).toBe(false)
    // A thread opened from Ramu's list shows there; with none, Ramu's chat does.
    expect(showsThread({ sidebar: 'ramu', activeTaskId: 't' }, false)).toBe(true)
    expect(showsThread({ sidebar: 'ramu', activeTaskId: null }, true)).toBe(false)
  })

  it('numbers ⌘1…⌘9 down the rail', () => {
    expect(sectionForDigit(1)).toBe('ramu')
    expect(sectionForDigit(3)).toBe('needs-you')
    expect(sectionForDigit(8)).toBe('customize')
    expect(sectionForDigit(9)).toBe('usage')
    expect(sectionForDigit(10)).toBeNull()
  })

  it('makes ⌘N start what the section holds', () => {
    expect(newActionOf('ramu')).toBe('thread')
    expect(newActionOf('routines')).toBe('routine')
    expect(newActionOf('threads')).toBe('thread')
    expect(newActionOf('pulls')).toBe('thread')
  })
})

describe('rail badges', () => {
  const pull = (url: string, stage: MergedPullRequestRow['stage'], threads: string[] = [], group = 'review') =>
    ({
      pr: { url, state: 'open', group },
      stage,
      host: 'h',
      sources: [{ host: 'h', threads: threads.map((taskId) => ({ taskId, title: taskId })) }],
    }) as unknown as MergedPullRequestRow

  it('counts only Needs you and pull requests, each thing once', () => {
    const model = {
      waiting: [{ computerId: 'h', taskId: 'a' }],
      failed: [],
      pullRequests: [],
    } as unknown as Parameters<typeof needsYouThreadKeys>[0]
    const rows = [
      pull('1', 'review-required', ['a']),
      pull('2', 'review-required'),
      pull('3', 'checks-pending', [], 'mine'),
    ]
    const badges = railBadges({
      needsYou: 1,
      pullRequestsWaiting: pullRequestsWaitingElsewhere(rows, needsYouThreadKeys(model)),
    })
    expect(badges['needs-you']).toBe(1)
    // #1 is held by a thread Needs you already counts; #3 waits on nobody.
    expect(badges.pulls).toBe(1)
    for (const section of SECTIONS.filter((section) => section !== 'needs-you' && section !== 'pulls'))
      expect(badges[section]).toBe(0)
  })

  it('never shows a negative count', () => {
    expect(railBadges({ needsYou: -1, pullRequestsWaiting: -3 })).toMatchObject({ 'needs-you': 0, pulls: 0 })
  })
})
