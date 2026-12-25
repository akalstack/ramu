import { describe, expect, it } from 'vitest'
import type { PullRequestTimelineEvent } from '../src/types'
import { timelineEntries, timelineShown } from '../src/pullRequestTimeline'

const event = (kind: PullRequestTimelineEvent['kind'], actor: string, at: number) =>
  ({ kind, actor, at }) as PullRequestTimelineEvent

describe('timeline entries', () => {
  it('reads consecutive commits by one person as one push, and keeps other events apart', () => {
    const rows = timelineEntries([
      event('commit', 'ana', 1),
      event('commit', 'ana', 2),
      event('commit', 'bo', 3),
      event('comment', 'ana', 4),
      event('commit', 'ana', 5),
    ])
    expect(
      rows.map((row) => (row.kind === 'commits' ? `commits:${row.actor}:${row.events.length}` : row.kind)),
    ).toEqual(['commits:ana:2', 'commits:bo:1', 'event', 'commits:ana:1'])
  })
})

describe('timeline of a merge', () => {
  const shown = (...events: PullRequestTimelineEvent[]) => timelineShown(events).map(({ kind }) => kind)

  it('is one row, whether the close comes before or after it, at the same time or slightly apart', () => {
    expect(shown(event('merged', 'ana', 1000), event('closed', 'ana', 1000))).toEqual(['merged'])
    expect(shown(event('merged', 'ana', 1000), event('closed', 'ana', 3000))).toEqual(['merged'])
    expect(shown(event('closed', 'ana', 1000), event('merged', 'ana', 3000))).toEqual(['merged'])
    expect(shown(event('merged', 'ana', 1000), event('comment', 'bo', 1500), event('closed', 'ana', 2000))).toEqual([
      'merged',
      'comment',
    ])
  })

  it('keeps a real close that was reopened before the merge', () => {
    expect(
      shown(
        event('closed', 'ana', 1),
        event('reopened', 'ana', 2),
        event('merged', 'ana', 3),
        event('closed', 'ana', 3),
      ),
    ).toEqual(['closed', 'reopened', 'merged'])
  })

  it('keeps a close without a merge', () => {
    expect(shown(event('comment', 'bo', 1), event('closed', 'ana', 2))).toEqual(['comment', 'closed'])
  })

  it('leaves the merge close out of the rows both apps draw', () => {
    expect(timelineEntries([event('merged', 'ana', 1), event('closed', 'ana', 1)])).toHaveLength(1)
  })
})
