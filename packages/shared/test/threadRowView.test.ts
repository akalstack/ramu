import { describe, expect, it } from 'vitest'
import { rowActionRequest, threadRowView, threadRowWork } from '../src/chat/threadRowView'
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

  it('says its result or its failure under the title, and the result gives way to the opened report', () => {
    expect(view({ report: report({ detail: 'All done.\nMore.' }) }).line).toEqual({
      text: 'All done.',
      tone: 'muted',
      preview: true,
    })
    expect(view({ report: report({ outcome: 'failed', reason: 'Tests failed\nlog' }) }).line).toEqual({
      text: 'Tests failed',
      tone: 'bad',
    })
  })
})

describe('a card whose need has passed', () => {
  const person = (why: string) => ({ state: 'waiting', waiting: { on: 'person', why } }) as never
  const wait = (count: Partial<Record<'questions' | 'approvals', number>>, title = 'Which branch?') =>
    task({
      status: 'needs-input',
      inputSummary: {
        count: 1,
        approvals: count.approvals ?? 0,
        connectors: 0,
        requests: [{ sessionId: 's', requestId: 'r', kind: count.approvals ? 'approval' : 'question', title }],
      },
    })
  const needs = [
    ['a question', 'input', wait({ questions: 1 }), 'input', 'Answered'],
    ['an approval', 'approval', wait({ approvals: 1 }), 'approval', 'Continued'],
    ['a turn limit', 'turn-limit', undefined, 'input', 'Continued'],
  ] as const
  const quiet = { tone: 'muted', ask: null, ongoing: false, glyph: 'idle' }

  it.each(needs)('asks for %s while it is open, then says what became of it', (_name, why, open, ask, word) => {
    const asked = report({ outcome: 'needs-input', lifecycle: person(why), detail: 'Which branch?' })
    if (open)
      expect(view({ report: asked, task: open, later: true })).toMatchObject({ state: 'Needs you', tone: 'warn', ask })
    // Settled in the thread, in Needs you or on another device: the live state alone says so, with no new report.
    for (const live of [
      task({ status: 'running' }),
      task({ status: 'ready-for-review' }),
      task({ status: 'idle', doneAt: 1 }),
    ])
      expect(view({ report: asked, task: live, later: true })).toMatchObject({ ...quiet, state: word })
  })

  it('goes quiet for a report from before hosts said what it waited for', () => {
    const asked = report({ outcome: 'needs-input' })
    expect(view({ report: asked, task: task({ status: 'ready-for-review' }), later: true })).toMatchObject({
      ...quiet,
      state: 'Answered',
    })
  })

  it('says how its question ended when that is known, and never that a thread that failed or stopped was answered', () => {
    const asked = report({ outcome: 'needs-input' })
    const live = task({ status: 'running' })
    const ended = { ...question, open: false, outcome: 'dismissed' }
    expect(view({ report: asked, task: live, question: ended, later: true }).state).toBe('Dismissed')
    for (const status of ['failed', 'archived'])
      expect(view({ report: asked, task: task({ status }), later: true })).toMatchObject({
        ...quiet,
        state: 'No longer waiting',
      })
  })

  it('leaves asking to the newest card, whichever need the thread has now', () => {
    const open = wait({ questions: 1 })
    const asked = report({ outcome: 'needs-input', lifecycle: person('approval') })
    const cards = [
      view({ thread: {}, task: open, question, older: true }),
      view({ report: asked, task: open, later: true, older: true }),
      view({ report: report(), task: open, later: true, older: true }),
      view({ report: asked, task: open, later: true }),
    ]
    expect(cards.map((card) => [card.state, card.tone, card.ask])).toEqual([
      ['Needs you', 'muted', null],
      ['Asked you', 'muted', null],
      ['Finished', 'good', null],
      ['Needs you', 'warn', 'input'],
    ])
  })

  it('says on the card that speaks for the thread how it stands now', () => {
    const asked = report({ outcome: 'needs-input' })
    const states = ['running', 'ready-for-review', 'failed'].map((status) =>
      view({ report: asked, task: task({ status, executionState: 'idle' }) }),
    )
    expect(states.map((card) => [card.state, card.ask])).toEqual([
      ['Working', null],
      ['Finished', null],
      ['Failed', null],
    ])
  })

  it('keeps a failure as a past one once the thread runs again', () => {
    const failed = report({ outcome: 'failed', reason: 'Tests failed' })
    expect(view({ report: failed, task: task({ status: 'running' }), later: true })).toMatchObject({
      ...quiet,
      state: 'Failed',
      line: { text: 'Tests failed', tone: 'muted' },
    })
    expect(view({ report: failed, task: task({ status: 'failed' }), later: true }).tone).toBe('bad')
  })

  it('goes by what another host last said, and asks nothing for a thread that is gone', () => {
    const asked = report({ outcome: 'needs-input', host: 'Mac mini' })
    expect(view({ report: asked, later: true }).state).toBe('Needs you')
    expect(view({ report: report({ outcome: 'needs-input' }), question, gone: true })).toMatchObject({
      ...quiet,
      state: 'No longer waiting',
    })
  })
})

describe('the pull requests of a settled thread', () => {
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
  const settled = { ongoing: false, ask: null }
  const work = (one: TaskPullRequest, rest: Partial<Parameters<typeof threadRowWork>[1]> = {}) =>
    threadRowWork({ pullRequest: one }, { ...settled, ...rest }, say)

  it('says nothing of them while the thread works or asks', () => {
    const failing = pr({ checks: 'failure', stage: 'checks-failing' })
    expect(work(failing, { ongoing: true })).toBeNull()
    expect(work(failing, { ask: 'input' })).toBeNull()
  })

  it('names the only one, with the one step it needs', () => {
    expect(work(pr({ state: 'merged', stage: 'merged' }))).toEqual({
      text: 'Pull request #7 merged',
      tone: 'good',
      url: 'https://github.com/o/r/pull/7',
    })
    expect(work(pr({ stage: 'ready' }))).toMatchObject({ act: { kind: 'merge' } })
    expect(work(pr({ stage: 'ready', merging: 'auto' }))?.act).toBeUndefined()
    expect(work(pr({ checks: 'failure', stage: 'checks-failing' }))).toMatchObject({
      text: 'Checks failed on pull request #7',
      act: { kind: 'fix', why: 'checks' },
    })
    expect(work(pr({ stage: 'conflicts' }))).toMatchObject({ act: { kind: 'fix', why: 'conflicts' } })
    // Another thread is on it.
    expect(work(pr({ stage: 'conflicts', resolving: { taskId: 'x', title: 'X' } }))?.act).toBeUndefined()
  })

  it('counts several in one phrase, and offers one way to all that wait', () => {
    const merged = pr({ number: 8, state: 'merged', stage: 'merged' })
    const ready = pr({ number: 9, stage: 'ready' })
    const failing = pr({ checks: 'failure', stage: 'checks-failing' })
    expect(work({ ...failing, otherCount: 3, others: [merged, merged, merged] })).toMatchObject({
      text: '4 pull requests · 1 needs a fix',
      act: { kind: 'fix' },
    })
    expect(work({ ...ready, otherCount: 2, others: [ready, ready] })).toMatchObject({
      text: '3 pull requests · 3 are ready to merge',
      act: { kind: 'review', count: 3 },
    })
    expect(work({ ...merged, otherCount: 1, others: [merged] })?.text).toBe('2 pull requests · All merged')
  })
})

describe('what a thread asks, read from the thread itself', () => {
  const asking = (request: object | null) =>
    task({
      status: request ? 'needs-input' : 'running',
      inputSummary: request && {
        count: 1,
        approvals: 0,
        connectors: 0,
        requests: [{ sessionId: 's', requestId: 'q', kind: 'question', title: 'Sign in to the bank', ...request }],
      },
    })

  it('says the task and its own answers, though the question itself was never passed on', () => {
    const row = view({
      thread: {},
      task: asking({
        choices: { key: '0', options: ['Done', "I can't"] },
        open: { kind: 'browser', label: 'Open sign-in' },
      }),
      report: report({ outcome: 'needs-input', detail: 'I will wait here.' }),
    })
    expect(row).toMatchObject({ state: 'Needs you', ask: 'input', line: { text: 'Sign in to the bank' } })
    expect(rowActionRequest(row.request)).toEqual({
      sessionId: 's',
      requestId: 'q',
      place: { kind: 'browser', label: 'Open sign-in' },
      key: '0',
      answers: ['Done', "I can't"],
    })
    expect(rowActionRequest({ ...row.request!, open: undefined })).toBeNull()
  })

  it('drops it the moment the thread no longer waits, whatever the passed on question still says', () => {
    const row = view({ thread: {}, task: asking(null), question })
    expect(row).toMatchObject({ state: 'Working', ask: null })
    expect(row.request).toBeUndefined()
  })

  it('never shows the agent’s last words as what it needs', () => {
    expect(view({ report: report({ outcome: 'needs-input', detail: 'All set, waiting.' }) }).line).toBeUndefined()
  })

  it('says what a finished one came back with', () => {
    const line = view({
      thread: {},
      task: task({ status: 'idle', doneAt: 1 }),
      report: report({ detail: 'Fixed it.' }),
    }).line
    expect(line).toEqual({ text: 'Fixed it.', tone: 'muted', preview: true })
  })
})
