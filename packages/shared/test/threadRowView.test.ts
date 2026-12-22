import { describe, expect, it } from 'vitest'
import { reportDelivery, reportPullRequests } from '../src/chat/threadReport'
import { threadRowPullRequests, threadRowView } from '../src/chat/threadRowView'
import { translate, type TranslationValues } from '../src/i18n'
import type { TaskPullRequest, ThreadReportOrigin } from '../src/types'

const say = (text: string, values?: TranslationValues) => translate('en', text, values)
type Input = Parameters<typeof threadRowView>[0]
const view = (input: Input) => threadRowView(input, say)
const task = (rest: object) => ({ status: 'idle', ...rest }) as NonNullable<Input['task']>
const report = (rest: Partial<ThreadReportOrigin> = {}): ThreadReportOrigin => ({
  kind: 'thread-report',
  taskId: 't',
  title: 'Fix it',
  outcome: 'completed',
  ...rest,
})
const question: NonNullable<Input['question']> = {
  open: true,
  request: {
    requestId: 'q',
    questions: [{ header: 'Branch', question: '\n**Which** branch?\nPick one.', options: [], multiSelect: false }],
  },
}

describe('a started thread’s row', () => {
  it('says each state in one word, bright only while it goes on or asks', () => {
    const rows = [
      view({ thread: {}, task: task({ status: 'running' }) }),
      view({ thread: {}, task: task({ status: 'idle', waitingOn: [{ taskId: 'b', title: 'Other' }] }) }),
      view({ thread: {}, task: task({ status: 'needs-input', inputSummary: { kind: 'question', count: 1 } }) }),
      view({ thread: {}, task: task({ status: 'idle', doneAt: 1 }) }),
      view({ thread: { error: 'No login' } }),
    ]
    expect(rows.map((row) => [row.state, row.glyph, row.ongoing])).toEqual([
      ['Working', 'running', true],
      ['Waiting', 'idle', true],
      ['Needs you', 'needs-you', true],
      ['Finished', 'done', false],
      ['Failed', 'failed', false],
    ])
  })

  it('shows the first line of what it asks, and offers Answer', () => {
    expect(view({ thread: {}, question })).toMatchObject({
      state: 'Needs you',
      glyph: 'needs-you',
      ongoing: true,
      ask: 'input',
      line: { text: 'Which branch?', tone: 'warn' },
    })
  })

  it('drops the question once it, or the thread, no longer waits', () => {
    expect(view({ thread: {}, question: { ...question, open: false } }).ask).toBeNull()
    const working = view({ thread: {}, task: task({ status: 'running' }), question })
    expect(working).toMatchObject({ state: 'Working', ask: null })
    expect(working.line).toBeUndefined()
  })

  it('says why it failed without being opened, and what a waiting one waits for beside its state', () => {
    expect(view({ thread: { error: 'No login\nTrace…' } }).line).toEqual({ text: 'No login', tone: 'bad' })
    expect(view({ thread: { pending: true, host: 'Mac mini' } })).toMatchObject({
      state: 'Waiting',
      note: 'Waiting for Mac mini',
    })
  })

  it('goes on from its report where this host has no such thread', () => {
    expect(view({ thread: { host: 'Mac mini' } }).state).toBe('Working')
    expect(view({ thread: { host: 'Mac mini' }, report: report() })).toMatchObject({
      state: 'Finished',
      ongoing: false,
    })
  })
})

describe('a report’s row', () => {
  it('says how a run that did not finish ended, never that it waits', () => {
    const states = (['interrupted', 'cancelled', 'failed', 'needs-input'] as const).map(
      (outcome) => view({ report: report({ outcome }) }).state,
    )
    expect(states).toEqual(['Interrupted', 'Stopped', 'Failed', 'Needs you'])
    expect(view({ report: report({ outcome: 'interrupted', midWork: true }) }).state).toBe('Stopped mid-work')
    expect(view({ report: report({ outcome: 'interrupted', unconfirmed: true }) }).state).toBe('Not confirmed')
  })

  it('reads the live thread first, so a thread at work again says so', () => {
    expect(view({ report: report(), task: task({ status: 'running' }) })).toMatchObject({
      state: 'Working again',
      ongoing: true,
    })
  })

  it('keeps the report itself folded: only a question or a failure is said under the title', () => {
    expect(view({ report: report({ detail: 'All done.' }) }).line).toBeUndefined()
    expect(view({ report: report({ outcome: 'failed', reason: 'Tests failed\nlog' }) }).line).toEqual({
      text: 'Tests failed',
      tone: 'bad',
    })
  })
})

describe('the pull request beside the title', () => {
  const pr = (rest: object) =>
    ({
      repoId: 'r',
      number: 7,
      title: 'Change',
      url: 'https://github.com/o/r/pull/7',
      state: 'open',
      draft: false,
      stage: 'review-required',
      checks: 'success',
      ...rest,
    }) as TaskPullRequest
  const beside = (one: TaskPullRequest) => threadRowPullRequests(null, reportPullRequests({ pullRequest: one }), say)

  it('leads with its checks, or with what blocks it', () => {
    expect(beside(pr({}))[0]).toMatchObject({ text: '#7', status: 'Checks passed', checks: 'success' })
    expect(beside(pr({ checks: 'pending', stage: 'checks-pending' }))[0]).toMatchObject({ status: 'Checks running' })
    for (const checks of ['success', 'failure']) {
      const [conflicts] = beside(pr({ stage: 'conflicts', checks }))
      expect(conflicts).toMatchObject({ tone: 'bad', status: expect.stringMatching(/conflict/i) })
      expect(conflicts?.checks).toBeUndefined()
    }
  })

  it('names the merged one, and nothing for a bare commit', () => {
    const merged = reportDelivery({}, say, {
      lifecycle: { state: 'delivered', delivered: { via: 'merged', number: 7, url: 'https://github.com/o/r/pull/7' } },
    })
    expect(threadRowPullRequests(merged, [], say)).toEqual([
      expect.objectContaining({ text: '#7', status: 'Merged into main', tone: 'good' }),
    ])
    expect(threadRowPullRequests(reportDelivery({ delivery: 'pushed', commit: 'abc1234' }, say), [], say)).toEqual([])
  })
})
