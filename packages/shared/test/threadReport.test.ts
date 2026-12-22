import { describe, expect, it } from 'vitest'
import {
  REPORT_STATES,
  reportAsk,
  reportCommit,
  reportDelivery,
  reportNeedsYou,
  reportOngoing,
  reportPictures,
  reportPullRequests,
  reportShow,
  reportState,
  reportWords,
  shortReport,
} from '../src/chat/threadReport'
import type { ThreadReportOrigin } from '../src/types'
import type { TranslationValues } from '../src/i18n'

const say = (text: string, values?: TranslationValues) =>
  text.replace(/\{(\d+)\}/g, (_, key: string) => String(values?.[key] ?? ''))

const base: ThreadReportOrigin = {
  kind: 'thread-report',
  taskId: 't1',
  title: 'Fix the header',
  outcome: 'completed',
  detail: 'A long reply the person reads only with Show more.',
}

describe('shortReport', () => {
  it('reads a delivered pull request as one result line and its link', () => {
    expect(
      shortReport(
        {
          ...base,
          branch: 'ramu/header',
          commit: 'abcdef1234567',
          pushed: true,
          lifecycle: {
            state: 'delivered',
            delivered: { via: 'pull-request', url: 'https://example.test/pr/7', number: 7 },
          },
        },
        say,
      ),
    ).toEqual({
      result: { text: 'Delivered · PR #7', tone: 'good' },
      link: { kind: 'url', url: 'https://example.test/pr/7', text: '#7' },
      points: [],
    })
  })

  it('names pushed work by its branch and commit, and a verified run as verified', () => {
    expect(
      shortReport(
        {
          ...base,
          branch: 'ramu/header',
          commit: 'abcdef1234567',
          pushed: true,
          lifecycle: { state: 'verified', verified: { checks: [] } },
        },
        say,
      ),
    ).toEqual({
      result: { text: 'Verified', tone: 'good' },
      link: { kind: 'commit', text: 'abcdef1', label: 'Commit abcdef1234567' },
      points: [{ text: 'Pushed from ramu/header', tone: 'good' }],
    })
  })

  it('says a commit already on the base branch is there, instead of where it was pushed from', () => {
    const short = shortReport(
      { ...base, branch: 'ramu/header', commit: 'abcdef1234567', pushed: true, landed: 'origin/main' },
      say,
    )
    expect(short.points).toEqual([
      { text: 'Landed on origin/main as abcdef1', tone: 'good', label: 'Commit abcdef1234567' },
    ])
    expect(short.link).toBeUndefined()
  })

  it('says nothing of the checks an older report carries', () => {
    const old = {
      ...base,
      outcome: 'failed',
      commit: 'abc1234',
      pushed: false,
      checks: [{ command: 'pnpm test', verdict: 'failed' }],
      unobserved: [{ kind: 'check', text: 'pnpm test' }],
    } as ThreadReportOrigin
    expect(shortReport(old, say)).toEqual({
      result: { text: 'Failed', tone: 'bad' },
      link: { kind: 'commit', text: 'abc1234', label: 'Commit abc1234' },
      points: [{ text: 'Not pushed yet', tone: 'warn' }],
    })
    // A finished thread whose old report lists a failed run is still done, and asks nothing.
    const done = { ...base, checks: [{ command: 'pnpm test', verdict: 'failed' }] } as ThreadReportOrigin
    expect(reportState(done)).toBe('done')
    expect(reportNeedsYou(done)).toBe(false)
  })

  it('reads a finished report from before lifecycles as finished, with no link or points', () => {
    expect(shortReport(base, say)).toEqual({ result: { text: 'Finished', tone: 'good' }, points: [] })
  })

  it('reads a thread that ended its turn mid-work as stopped mid-work, not as interrupted', () => {
    expect(shortReport({ ...base, outcome: 'interrupted', midWork: true }, say).result).toEqual({
      text: 'Stopped mid-work',
      tone: 'warn',
    })
  })
})

describe('how much of a report shows', () => {
  it('opens a report that needs the person, and keeps routine success short', () => {
    expect(reportNeedsYou({ ...base, outcome: 'failed' })).toBe(true)
    expect(reportNeedsYou({ ...base, outcome: 'cancelled' })).toBe(true)
    expect(reportNeedsYou({ ...base, outcome: 'needs-input' })).toBe(true)
    expect(
      reportNeedsYou({ ...base, lifecycle: { state: 'waiting', waiting: { on: 'person', why: 'approval' } } }),
    ).toBe(true)
    expect(reportNeedsYou({ ...base, outcome: 'interrupted' })).toBe(false)
    expect(reportNeedsYou(base)).toBe(false)
    expect(reportShow({ ...base, outcome: 'failed' }, { answered: false, grouped: true })).toBe('open')
    expect(reportShow(base, { answered: false, grouped: false })).toBe('short')
    expect(reportShow(base, { answered: false, grouped: true })).toBe('line')
    // Once the chat answered it, even a failure folds to its result line.
    expect(reportShow({ ...base, outcome: 'failed' }, { answered: true, grouped: false })).toBe('line')
  })

  it('finds the screenshots a report links, each once and at most four', () => {
    const detail = [
      'Before: ![Header before](/tmp/shots/before.png) and after: [after](</tmp/my shots/after.png>).',
      'Also /Users/me/Ramu/out/phone-dark.png, the same /tmp/shots/before.png, and a [log](/tmp/run.log).',
      'More: https://example.test/a.jpg ![web](https://example.test/b.webp) /tmp/c.gif /tmp/d.jpeg',
    ].join('\n')
    expect(reportPictures({ detail })).toEqual([
      { src: '/tmp/shots/before.png', alt: 'Header before' },
      { src: '/tmp/my shots/after.png', alt: 'after' },
      { src: '/Users/me/Ramu/out/phone-dark.png', alt: 'phone-dark.png' },
      { src: 'https://example.test/b.webp', alt: 'web' },
    ])
    expect(reportPictures({})).toEqual([])
  })
})

describe('the report card', () => {
  it('says every state with one chip, from the live thread where known', () => {
    expect(reportState(base)).toBe('done')
    expect(reportState({ ...base, outcome: 'needs-input' })).toBe('needs-you')
    expect(reportState({ ...base, outcome: 'failed' })).toBe('failed')
    expect(reportState({ ...base, outcome: 'interrupted' })).toBe('waiting')
    expect(reportState(base, { lifecycle: { state: 'running' } })).toBe('working')
    expect(reportState(base, { lifecycle: { state: 'waiting', waiting: { on: 'person', why: 'input' } } })).toBe(
      'needs-you',
    )
    expect(Object.values(REPORT_STATES).map((state) => state.label)).toEqual([
      'Needs you',
      'Working',
      'Finished',
      'Failed',
      'Waiting',
    ])
  })

  it('says where the work stands, live first, then as the report read it', () => {
    expect(reportDelivery({ ...base, delivery: 'none' }, say)).toMatchObject({
      state: 'none',
      text: 'Nothing committed',
    })
    expect(reportDelivery({ ...base, delivery: 'local', pushed: false }, say)?.text).toBe('Not pushed')
    expect(reportDelivery({ ...base, landed: 'origin/main', delivery: 'landed' }, say)?.text).toBe('Merged into main')
    // An older report has only pushed and landed.
    expect(reportDelivery({ ...base, pushed: true }, say)?.state).toBe('pushed')
    expect(reportDelivery(base, say)).toBeNull()
    expect(
      reportDelivery({ ...base, delivery: 'pushed' }, say, {
        lifecycle: { state: 'delivered', delivered: { via: 'merged', commit: 'abc1234', branch: 'main' } },
      })?.state,
    ).toBe('landed')
  })

  it('says why it stopped once, without the Error: line its detail carries for older clients', () => {
    expect(
      reportWords({
        ...base,
        outcome: 'failed',
        reason: 'Out of disk',
        detail: 'Error: Out of disk\n\nI ran out of room.',
      }),
    ).toEqual({ reason: 'Out of disk', message: 'I ran out of room.' })
    // An older report has only the detail.
    expect(reportWords({ ...base, detail: 'Error: Out of disk\n\nI ran out of room.' })).toEqual({
      reason: 'Out of disk',
      message: 'I ran out of room.',
    })
    // Words that already say the reason in full show it there alone.
    expect(
      reportWords({ ...base, reason: 'Needs a token', detail: 'Error: Needs a token\n\nIt Needs a token to go on.' }),
    ).toEqual({
      message: 'It Needs a token to go on.',
    })
  })
})

describe('a report sent while nothing was committed', () => {
  // As an older host sent it for a branch with no commits of its own: the base's head as "landed", never pushed.
  const waiting: ThreadReportOrigin = {
    ...base,
    title: 'Fix the Morning brief card',
    outcome: 'needs-input',
    branch: 'fix/morning-brief-chat-start-card',
    commit: '65d5afb66fcc',
    pushed: false,
    landed: 'origin/main',
    lifecycle: { state: 'waiting', waiting: { on: 'person', why: 'approval', requests: 1 } },
  }

  it('claims neither landed work nor the base commit as its own', () => {
    expect(reportDelivery(waiting, say)).toBeNull()
    expect(reportCommit(waiting)).toBeNull()
    expect(shortReport(waiting, say).points).toEqual([])
    expect(shortReport(waiting, say).link).toBeUndefined()
    // A report that says where its work is keeps its commit.
    expect(reportCommit({ ...waiting, delivery: 'landed', pushed: true })).toBe('65d5afb66fcc')
    expect(reportCommit({ ...waiting, delivery: 'none', pushed: true })).toBeNull()
  })

  it('asks for the approval to be reviewed, and nothing once the live thread no longer waits', () => {
    expect(reportAsk(waiting)).toBe('approval')
    expect(reportAsk({ ...waiting, lifecycle: undefined })).toBe('input')
    expect(reportAsk(waiting, { lifecycle: { state: 'running' } })).toBeNull()
    expect(
      reportAsk(base, { lifecycle: { state: 'waiting', waiting: { on: 'person', why: 'approval', requests: 1 } } }),
    ).toBe('approval')
    expect(
      reportAsk(base, { lifecycle: { state: 'waiting', waiting: { on: 'person', why: 'goal-blocked' } } }),
    ).toBeNull()
    expect(reportAsk(base)).toBeNull()
  })
})

describe('reportPullRequests', () => {
  const pr = (number: number, extra: object = {}) => ({
    repoId: `repo-${number}`,
    number,
    title: 'Change',
    url: `https://github.com/o/r${number}/pull/${number}`,
    state: 'open' as const,
    draft: false,
    stage: 'review-required' as const,
    ...extra,
  })

  it('offers Merge only for an open pull request of its own that can merge now', () => {
    const rows = reportPullRequests({
      pullRequest: {
        ...pr(1, { checks: 'success', stage: 'ready' }),
        others: [
          pr(2, { stage: 'checks-pending', checks: 'pending' }),
          pr(3, { role: 'reviewer' }),
          pr(4, { state: 'merged', stage: 'merged' }),
          pr(5, { draft: true, stage: 'draft' }),
        ],
      },
    })
    expect(rows.map((row) => [row.number, row.status, row.merge, row.whenReady])).toEqual([
      [1, ['Checks passed', 'Ready to merge'], true, false],
      [2, ['Checks running'], false, true],
      [5, ['Draft'], false, false],
    ])
  })

  it('shows none for a thread without one', () => {
    expect(reportPullRequests(undefined)).toEqual([])
    expect(reportPullRequests({ pullRequest: null })).toEqual([])
  })
})

describe('reportOngoing', () => {
  it('reads running, waiting and needs-you cards as ongoing and settled ones as not', () => {
    const live = (state: 'running' | 'waiting' | 'queued') => ({ lifecycle: { state } }) as never
    expect(reportOngoing('working')).toBe(true)
    expect(reportOngoing('needs-you')).toBe(true)
    expect(reportOngoing('waiting', live('waiting'))).toBe(true)
    expect(reportOngoing('waiting')).toBe(false)
    expect(reportOngoing('done')).toBe(false)
    expect(reportOngoing('failed')).toBe(false)
  })
})
