import { describe, expect, it } from 'vitest'
import {
  REPORT_STATES,
  reportAsk,
  reportCheckSummary,
  reportCommit,
  reportChecks,
  reportDelivery,
  reportNeedsYou,
  reportPictures,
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
  it('reads a delivered pull request as one result line, its link and the checks that passed', () => {
    expect(
      shortReport(
        {
          ...base,
          branch: 'ramu/header',
          commit: 'abcdef1234567',
          pushed: true,
          checks: [
            { command: 'pnpm test', verdict: 'passed' },
            { command: 'pnpm lint', verdict: 'passed' },
          ],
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
      points: [{ text: '2 checks passed', tone: 'good', label: 'pnpm test, pnpm lint' }],
      notes: [],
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
          checks: [{ command: 'pnpm test', verdict: 'passed' }],
          lifecycle: { state: 'verified', verified: { checks: ['pnpm test'] } },
        },
        say,
      ),
    ).toEqual({
      result: { text: 'Verified', tone: 'good' },
      link: { kind: 'commit', text: 'abcdef1', label: 'Commit abcdef1234567' },
      points: [
        { text: 'Pushed from ramu/header', tone: 'good' },
        { text: 'Passed: pnpm test', tone: 'good', label: 'pnpm test' },
      ],
      notes: [],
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

  it('says where Ramu landed work without a pull request', () => {
    const short = shortReport(
      {
        ...base,
        commit: 'abcdef1234567',
        lifecycle: { state: 'delivered', delivered: { via: 'merged', commit: 'abcdef1234567', branch: 'main' } },
      },
      say,
    )
    expect(short.points[0]).toEqual({ text: 'Landed on main as abcdef1', tone: 'good', label: 'Commit abcdef1234567' })
    expect(short.link).toBeUndefined()
  })

  it('folds every warning into notes and keeps at most three points', () => {
    const short = shortReport(
      {
        ...base,
        outcome: 'failed',
        commit: 'abc1234',
        pushed: false,
        checks: [
          { command: 'pnpm test', verdict: 'failed' },
          { command: 'pnpm e2e', verdict: 'failed' },
          { command: 'pnpm lint | tail', verdict: 'masked' },
          { command: 'pnpm build', verdict: 'passed' },
        ],
        unobserved: [{ kind: 'file', text: 'src/a.ts' }],
      },
      say,
    )
    expect(short.result).toEqual({ text: 'Failed', tone: 'bad' })
    expect(short.points.map((point) => point.text)).toEqual(['Not pushed yet', 'Failed: pnpm test', 'Failed: pnpm e2e'])
    expect(short.notes).toEqual([
      'pnpm lint | tail: Status unknown',
      'Reported src/a.ts changed; Ramu did not see it change',
    ])
  })

  it('reads a finished report from before lifecycles as finished, with no link or points', () => {
    expect(shortReport(base, say)).toEqual({ result: { text: 'Finished', tone: 'good' }, points: [], notes: [] })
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
    expect(reportNeedsYou({ ...base, checks: [{ command: 'pnpm test', verdict: 'failed' }] })).toBe(true)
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
    expect(reportState({ ...base, checks: [{ command: 'pnpm test', verdict: 'failed' }] })).toBe('failed')
    expect(reportState({ ...base, outcome: 'interrupted' })).toBe('waiting')
    expect(reportState(base, { lifecycle: { state: 'running' } })).toBe('working')
    expect(reportState(base, { lifecycle: { state: 'waiting', waiting: { on: 'person', why: 'input' } } })).toBe(
      'needs-you',
    )
    expect(Object.values(REPORT_STATES).map((state) => state.label)).toEqual([
      'Needs you',
      'Working',
      'Done',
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
    expect(reportDelivery({ ...base, landed: 'origin/main', delivery: 'landed' }, say)?.text).toBe('On main')
    // An older report has only pushed and landed.
    expect(reportDelivery({ ...base, pushed: true }, say)?.state).toBe('pushed')
    expect(reportDelivery(base, say)).toBeNull()
    expect(
      reportDelivery({ ...base, delivery: 'local' }, say, {
        lifecycle: { state: 'waiting', waiting: { on: 'delivery', position: 2 } },
        delivery: { position: 2, state: 'queued' },
      })?.text,
    ).toMatch(/^In line to land · /)
    expect(
      reportDelivery({ ...base, delivery: 'pushed' }, say, {
        lifecycle: { state: 'delivered', delivered: { via: 'merged', commit: 'abc1234', branch: 'main' } },
      })?.state,
    ).toBe('landed')
  })

  it('sums the checks up in a few words and lists each with its short name and time', () => {
    const checks = [
      { command: 'pnpm --filter @ramu/web test', verdict: 'passed' as const, durationMs: 42_000 },
      { command: 'pnpm typecheck', verdict: 'passed' as const, durationMs: 500 },
    ]
    expect(reportCheckSummary({ ...base, checks }, say)).toEqual({ text: '2 checks passed', tone: 'good' })
    expect(
      reportCheckSummary({ ...base, checks: [...checks, { command: 'pnpm build', verdict: 'failed' }] }, say),
    ).toEqual({ text: 'build failed', tone: 'bad' })
    expect(reportCheckSummary(base, say)).toBeNull()
    const rows = reportChecks({ ...base, checks: [...checks, { command: 'pnpm build', verdict: 'failed' }] }, say)
    expect(rows.map((row) => [row.label, row.verdict, row.duration])).toEqual([
      ['build', 'failed', undefined],
      ['web tests', 'passed', '42s'],
      ['typecheck', 'passed', '<1s'],
    ])
    expect(rows[1]!.command).toBe('pnpm --filter @ramu/web test')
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
    checks: [{ command: 'npx vitest run test/morningBrief.test.ts', verdict: 'running' }],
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

  it('names a check that neither passed nor failed instead of counting it as not known', () => {
    expect(reportCheckSummary(waiting, say)).toEqual({ text: 'tests still running', tone: 'muted' })
    expect(
      reportCheckSummary(
        {
          ...base,
          checks: [
            { command: 'pnpm typecheck', verdict: 'passed' },
            { command: 'pnpm test', verdict: 'stale' },
            { command: 'pnpm lint', verdict: 'stale' },
          ],
        },
        say,
      ),
    ).toEqual({ text: '1 check passed · 2 checks ran before the last edit', tone: 'warn' })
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
