import { describe, expect, it } from 'vitest'
import { reportNeedsYou, reportPictures, reportShow, shortReport } from '../src/chat/threadReport'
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
