import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../src/runtime/transcript.ts'
import { turnPauses } from '@ramu/shared/chat/turnPauses'
import { RESUME_PROMPT } from '@ramu/shared/chat/visibleMessage'
import { endingError, foldTurns, formatDuration, groupTools, newestTurn } from '../src/runtime/turns.ts'

const tool = (id, at, isError = false) => [
  { kind: 'tool-use', toolUseId: id, name: 'Bash', title: `run ${id}`, summary: id, toolKind: 'execute', at },
  { kind: 'tool-result', toolUseId: id, summary: 'ok', isError, at },
]
const finished = [
  { kind: 'user', text: 'go', at: 1_000 },
  { kind: 'text', text: 'looking', at: 2_000 },
  ...tool('a', 3_000),
  { kind: 'text', text: 'done!', at: 65_000 },
  { kind: 'result', isError: false, text: '', costUsd: null, at: 66_000 },
]

test('durations roll over to minutes and hours like the desktop', () => {
  assert.equal(formatDuration(400), '<1s')
  assert.equal(formatDuration(35_000), '35s')
  assert.equal(formatDuration(60_000), '1m')
  assert.equal(formatDuration(768_000), '12m 48s')
  assert.equal(formatDuration(3_600_000), '1h')
  assert.equal(formatDuration(3_900_000), '1h 5m')
})

test('a finished turn folds routine steps under Worked for … and keeps the answer', () => {
  const rows = foldTurns(transcript(finished), false, false)
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['user', 'summary', 'text'],
  )
  assert.equal(rows[1].label, 'Worked for 1m 5s')
  assert.deepEqual(
    rows[1].items.map((r) => r.kind),
    ['text', 'tool'],
  )
  assert.equal(rows[2].text, 'done!')
})

test('the newest turn is the one the last message that is not a steer started', () => {
  const asked = [{ kind: 'user', text: 'go', messageId: 'u1', at: 1 }, ...tool('a', 2)]
  const start = (events) => {
    const items = transcript(events)
    return items.findIndex((item) => item.id === newestTurn(items))
  }
  assert.equal(start([...asked, { kind: 'user', text: 'also', steered: true, at: 4 }]), 0)
  assert.equal(newestTurn([]), undefined)
  // A report the agent carried its turn on from starts none, so the turn keeps the line that is open.
  const from = { kind: 'thread-report', taskId: 't', title: 'Other', outcome: 'completed' }
  const done = [...asked, { kind: 'text', text: 'Waiting', at: 5 }, { kind: 'result', isError: false, text: '', at: 6 }]
  assert.equal(start([...done, { kind: 'user', text: 'Report', from, at: 7 }, ...tool('b', 8)]), 0)
})

test('a turn no message started is named by its first step, however many turns are added above it', () => {
  const own = transcript(finished).slice(1)
  assert.equal(foldTurns(own, false, false)[0].id, `summary-${own[0].id}`)
})

test('a turn whose start is not loaded yet gives no time rather than a wrong one', () => {
  const whole = [{ kind: 'user', text: 'first', at: 1 }, ...finished.slice(1)]
  assert.equal(foldTurns(transcript(whole), false, false)[1].label, 'Worked for 1m 6s')
  assert.equal(foldTurns(transcript(finished.slice(1)), false, false)[0].label, 'Worked')
  const steered = [{ kind: 'user', text: 'also this', at: 30_000, steered: true }, ...finished.slice(2)]
  assert.equal(foldTurns(transcript(steered), false, false)[1].label, 'Worked')
  // Nor does a running one count from the wrong moment.
  const running = foldTurns(transcript(finished.slice(1, -1)), true, false)
  assert.equal(
    running.some((row) => row.running),
    false,
  )
})

test('a message on its way does not make the finished turn above read as resumed', () => {
  // The thread is busy for the next message before the host has echoed it.
  const resumed = foldTurns(transcript(finished), true, false)
  assert.equal(resumed[1].running?.text, 'Working for {0}')
  const sent = foldTurns(transcript(finished), true, false, undefined, [], true)
  assert.equal(sent[1].label, 'Worked for 1m 5s')
  assert.equal(sent[1].running, undefined)
})

test('a turn names the file it is editing now while it runs and folds under Worked for … once done', () => {
  const edit = (id, path, at, done = true) => [
    { kind: 'tool-use', toolUseId: id, name: 'Edit', summary: path, toolKind: 'edit', locations: [{ path }], at },
    ...(done ? [{ kind: 'tool-result', toolUseId: id, summary: 'ok', isError: false, at }] : []),
  ]
  const work = [
    { kind: 'user', text: 'fix both', at: 1_000 },
    ...edit('a', 'src/a.ts', 2_000),
    ...edit('b', 'src/a.ts', 3_000),
    ...edit('c', 'src/b.ts', 4_000, false),
  ]
  assert.equal(foldTurns(transcript(work), true, false)[1].running.text, 'Working for {0}')
  // Two parallel running edits count the active files.
  const parallel = [...work, ...edit('d', 'src/c.ts', 4_500, false)]
  assert.equal(foldTurns(transcript(parallel), true, false)[1].running.text, 'Working for {0}')
  const done = [
    ...work,
    { kind: 'tool-result', toolUseId: 'c', summary: 'ok', isError: false, at: 5_000 },
    ...tool('t', 6_000),
    { kind: 'text', text: 'fixed', at: 8_000 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: 9_000 },
  ]
  assert.equal(foldTurns(transcript(done), false, false)[1].label, 'Worked for 8s')
})

test('the running turn is not folded and shows its steps as they come', () => {
  const rows = foldTurns(transcript(finished.slice(0, 3)), true, false)
  // It counts at its top, on the row its summary will take, saying what it is doing, with nothing folded into it yet.
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['user', 'summary', 'text', 'tool'],
  )
  assert.equal(rows[1].running.text, 'Working for {0}')
  assert.deepEqual(rows[1].items, [])
  assert.equal(rows[1].id, foldTurns(transcript(finished), false, false)[1].id)
})

test('failed tools stay visible outside the fold, and stopped vs failed turns say so', () => {
  const events = [
    { kind: 'user', text: 'go', at: 0 },
    ...tool('a', 1_000),
    ...tool('b', 2_000, true),
    { kind: 'result', isError: true, text: 'interrupted', costUsd: null, at: 5_000 },
  ]
  const rows = foldTurns(transcript(events), false, false)
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['user', 'summary', 'tool'],
  )
  assert.equal(rows[1].label, 'Stopped after 5s')
  assert.equal(rows[2].status, 'failed')
  // An actual provider error reports Failed after … rather than Stopped after …
  const errored = [
    { kind: 'user', text: 'go', at: 0 },
    ...tool('a', 1_000),
    { kind: 'result', isError: true, text: 'Rate limit exceeded', costUsd: null, at: 5_000 },
  ]
  assert.equal(foldTurns(transcript(errored), false, false)[1].label, 'Failed after 5s')
})

test('an answer that mentions aborting still reads as worked, and one cut short by a message says so', () => {
  const answered = [
    ...finished.slice(0, 4),
    {
      kind: 'result',
      isError: false,
      text: 'I added an AbortController so the request can be interrupted.',
      costUsd: null,
      at: 66_000,
    },
  ]
  assert.equal(foldTurns(transcript(answered), false, false)[1].label, 'Worked for 1m 5s')
  const steered = [...finished.slice(0, 3), { kind: 'user', text: 'also add tests', at: 4_000 }, ...finished.slice(3)]
  const rows = foldTurns(transcript(steered), false, false).filter((r) => r.kind === 'summary')
  assert.deepEqual(
    rows.map((r) => r.label),
    ['Continued with your next message'],
  )
  const stopped = [
    ...finished.slice(0, 3),
    { kind: 'result', isError: false, text: 'cancelled', costUsd: null, at: 5_000 },
  ]
  assert.equal(foldTurns(transcript(stopped), false, false)[1].label, 'Stopped after 4s')
})

const goal = (patch = {}) => ({
  id: 'g1',
  objective: 'Login works',
  status: 'active',
  turns: 1,
  reason: '',
  updatedAt: 1,
  ...patch,
})
const goalEvent = (value) => ({ kind: 'goal', goal: value })

test('a stall gets its own line, apart from limit and pause, and completion evidence stays unshown', () => {
  const stall = { fingerprint: 'f', unchanged: 2, seq: 3 }
  const items = transcript([
    goalEvent(goal()),
    goalEvent(goal({ status: 'paused', pausedBy: 'provider-limit' })),
    goalEvent(goal({ status: 'paused' })),
    goalEvent(goal({ status: 'blocked', reason: 'No progress: the last 2 continuations changed nothing.', stall })),
    goalEvent(
      goal({
        status: 'completed',
        evidence: { changedFiles: ['src/login.ts'] },
      }),
    ),
  ])
  const notes = items.filter((item) => item.kind === 'note')
  assert.deepEqual(
    notes.map((n) => [n.goalNote, n.title, n.failed]),
    [
      ['set', 'Goal set', false],
      ['paused', 'Goal paused', false],
      ['stalled', 'No progress', true],
    ],
  )
  assert.match(notes[2].detail, /^No progress/)
  // Each note names its goal for the activity row; only a failure or a stall adds a detail beneath it.
  assert.ok(notes.every((note) => note.objective === goal().objective))
  assert.equal(notes[0].detail, undefined)
  const done = items.find((item) => item.kind === 'goal')
  // The agent's completion evidence (its checks and changed files) is not shown with the goal.
  assert.equal(done.detail, undefined)
})

test('published interactive content stays visible after provider completion and replay', () => {
  const reference = {
    id: 'content',
    version: 1,
    sessionId: 'session',
    title: 'Capacity',
    summary: 'Explore capacity',
    digest: 'hash',
    createdAt: 1,
    checked: true,
  }
  const events = [
    { kind: 'user', text: 'Show capacity', at: 1 },
    ...tool('preview', 2),
    { kind: 'interactive', reference, at: 3 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: 4 },
  ]
  const rows = foldTurns(transcript(events), false, false)
  assert.equal(rows.at(-1).kind, 'interactive')
  assert.deepEqual(rows.at(-1).reference, reference)
  assert.equal(
    rows.some((r) => r.kind === 'summary' && r.items.some((i) => i.kind === 'interactive')),
    false,
  )
  assert.deepEqual(foldTurns(transcript(structuredClone(events)), false, false), rows)
})

test('helper groups keep launch placement, stopped state, provider metadata and capabilities', () => {
  const events = [
    { kind: 'user', text: 'first' },
    {
      kind: 'agent',
      agentId: 'a',
      name: 'A',
      status: 'stopped',
      provider: 'codex',
      model: 'test',
      canStop: false,
      canMessage: false,
      startedAt: 10,
      endedAt: 20,
    },
    { kind: 'question', requestId: 'q', questions: [], requestSource: { sessionId: 'child', agentId: 'a', name: 'A' } },
    { kind: 'user', text: 'next' },
  ]
  const rows = transcript(events)
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['user', 'agents', 'question', 'user'],
  )
  assert.equal(rows[1].agents[0].status, 'stopped')
  assert.equal(rows[1].agents[0].provider, 'codex')
  assert.equal(rows[1].agents[0].endedAt, 20)
  assert.equal(rows[1].agents[0].canMessage, false)
  assert.equal(rows[2].requestSource.name, 'A')
})

test('a provider may reuse an approval id after its previous request was resolved', () => {
  const rows = transcript([
    { kind: 'permission-request', requestId: 'same', title: 'old', detail: 'old command' },
    { kind: 'request-resolved', requestId: 'same', outcome: 'allowed' },
    { kind: 'permission-request', requestId: 'same', title: 'new', detail: 'new command' },
  ])
  assert.equal(rows.at(-1).decision, undefined)
  assert.equal(rows.filter((row) => row.kind === 'permission').length, 1)
})

test('an approval the host can remember offers its rules on the phone, and a saved one can be forgotten', () => {
  const rows = transcript([
    {
      kind: 'permission-request',
      requestId: 'save',
      title: 'Run?',
      detail: 'pnpm test',
      approvalKey: 'k',
      approvalProjectId: 'p1',
      approvalPatterns: ['pnpm test *'],
      approvalReviewRule: 'rm -rf',
    },
    {
      kind: 'permission-request',
      requestId: 'once',
      title: 'Use the screen?',
      detail: 'Computer use',
      approvalKey: 'k2',
      approvalOnceOnly: true,
    },
    { kind: 'permission-request', requestId: 'done', title: 'Run?', detail: 'ls', approvalKey: 'k3' },
    { kind: 'request-resolved', requestId: 'done', outcome: 'allowed-project' },
  ]).filter((row) => row.kind === 'permission')
  assert.deepEqual(
    rows.map((row) => [row.id, row.rememberable, row.patterns, row.reviewRule, row.saved]),
    [
      ['save', { project: true }, ['pnpm test *'], 'rm -rf', undefined],
      // Computer use and other app capabilities ask every time, so nothing is offered to remember.
      ['once', undefined, undefined, undefined, undefined],
      ['done', { project: false }, undefined, undefined, 'project'],
    ],
  )
})

test('mobile groups consecutive tools inside live turns and finished work, preserving each result', () => {
  const events = [
    { kind: 'user', text: 'check', at: 1000 },
    ...tool('first', 2000),
    ...tool('second', 3000),
    { kind: 'text', text: 'Summary', at: 4000 },
  ]
  const live = foldTurns(transcript(events), true, false)
  const group = live.find((row) => row.kind === 'tools')
  assert.deepEqual(
    group.tools.map((entry) => [entry.id, entry.status, entry.detail]),
    [
      ['first', 'completed', 'ok'],
      ['second', 'completed', 'ok'],
    ],
  )
  const finished = foldTurns(
    transcript([...events, { kind: 'result', text: '', isError: false, at: 5000 }]),
    false,
    false,
  )
  assert.equal(finished.find((row) => row.kind === 'summary').items[0].kind, 'tools')
  assert.equal(finished.at(-1).text, 'Summary')
})

test('mobile keeps every thought beside tools in their group, the one still streaming too', () => {
  const events = [
    { kind: 'user', text: 'ship', at: 1000 },
    { kind: 'thinking', text: 'look first', at: 1500 },
    ...tool('first', 2000),
    { kind: 'thinking', text: 'then deploy', at: 2500 },
    ...tool('second', 3000),
    { kind: 'thinking', text: 'checking', at: 3500 },
  ]
  const live = foldTurns(transcript(events), true, false)
  const group = live.find((row) => row.kind === 'tools')
  assert.deepEqual(
    group.entries.map((entry) => entry.kind),
    ['thinking', 'tool', 'thinking', 'tool', 'thinking'],
  )
  assert.deepEqual(
    group.tools.map((entry) => entry.id),
    ['first', 'second'],
  )
  assert.equal(live.at(-1), group)
  // Reasoning with no tool beside it has no group to join.
  const alone = foldTurns(
    transcript([
      { kind: 'user', text: 'hi', at: 1 },
      { kind: 'thinking', text: 'hm', at: 2 },
    ]),
    true,
    false,
  )
  assert.equal(alone.at(-1).kind, 'thinking')
  const finished = foldTurns(
    transcript([
      ...events,
      { kind: 'text', text: 'Live', at: 4000 },
      { kind: 'result', text: '', isError: false, at: 5000 },
    ]),
    false,
    false,
  )
  const summary = finished.find((row) => row.kind === 'summary')
  assert.deepEqual(
    summary.items.map((row) => row.kind),
    ['tools'],
  )
  assert.equal(summary.items[0].entries.length, 5)
})

test('mobile preserves plan states and keeps unfinished steps visible after the turn', () => {
  const entries = [
    { content: 'Inspect', status: 'completed' },
    { content: 'Fix', status: 'in_progress' },
    { content: 'Verify', status: 'pending' },
  ]
  const items = transcript([
    { kind: 'plan', entries },
    { kind: 'result', text: '', isError: false },
  ])
  assert.deepEqual(items[0].entries, entries)
  assert.equal(foldTurns(items, false, false)[0].kind, 'plan')
})

test('a thread that stopped on an error can continue from it, past its end marker', () => {
  const rows = transcript([
    { kind: 'user', text: 'go', at: 1_000 },
    { kind: 'error', message: 'boom', at: 2_000 },
    { kind: 'result', text: '', isError: true, at: 3_000 },
  ])
  const error = rows.find((row) => row.kind === 'error')
  assert.equal(error.message, 'boom')
  assert.equal(endingError(rows), error.id)
  const later = transcript([
    { kind: 'error', message: 'boom', at: 1_000 },
    { kind: 'user', text: 'again', at: 2_000 },
  ])
  assert.equal(endingError(later), undefined)
})

test("the agent's background commands are processes, so the phone lists them with background terminals, not agents", async () => {
  const { mobileThreadActivity, providerCommands } = await import('../src/runtime/threadActivity.ts')
  const command = { agentId: 'bash-1', name: 'pnpm dev', status: 'running', taskType: 'local_bash', background: true }
  const chat = { items: [], queue: [], status: 'idle', commands: [command] }
  const activity = mobileThreadActivity(chat, true)
  assert.deepEqual(activity.helpers, [])
  assert.equal(activity.model.counts.active, 0)
  assert.deepEqual(
    providerCommands(chat).map((task) => [task.id, task.type]),
    [['bash-1', 'local_bash']],
  )
})

const LATER = 11 * 60_000

test('work long after a finished turn opens a running turn instead of folding into the finished one', () => {
  const events = [
    ...finished,
    { kind: 'thinking', text: 'Resuming the goal', at: 70_000 + LATER },
    { kind: 'text', text: 'Building the hero next.', at: 71_000 + LATER },
  ]
  const rows = foldTurns(transcript(events), true, false)
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['user', 'summary', 'text', 'summary', 'thinking', 'text'],
  )
  assert.equal(rows[1].label, 'Worked for 1m 5s')
  assert.equal(rows[3].running.text, 'Working for {0}')
  assert.equal(rows.at(-1).text, 'Building the hero next.')
})

test('a goal note stays where it happened instead of trailing every new step', () => {
  const goal = { kind: 'note', id: 'goal-set', title: 'Goal set', goalNote: 'set', objective: 'Ship it' }
  const items = transcript([...finished.slice(0, 2), ...tool('a', 3_000), ...tool('b', 4_000)])
  // Set between the two tools, as the agent did it.
  const at = items.findIndex((item) => item.kind === 'tool') + 1
  const withGoal = [...items.slice(0, at), goal, ...items.slice(at)]
  const kinds = (rows) => rows.map((row) => (row.kind === 'note' ? row.id : row.kind))
  assert.deepEqual(kinds(foldTurns(withGoal, true, false)), ['user', 'summary', 'text', 'tool', 'goal-set', 'tool'])
  // Finished, it stays above the answer with what was not folded; a note after the last step still closes the turn.
  const stop = { kind: 'note', id: 'stopped', title: 'Stopped' }
  const done = [...withGoal, ...transcript([{ kind: 'text', text: 'done!', at: 65_000 }]), stop]
  assert.deepEqual(kinds(foldTurns(done, false, false)), ['user', 'summary', 'goal-set', 'text', 'stopped'])
})

test('a steered message stays in its turn: one summary for the whole turn and "Continued for" after the steer', () => {
  const rows = foldTurns(
    transcript([
      { kind: 'user', text: 'go', at: 1_000 },
      ...tool('a', 2_000),
      { kind: 'user', text: 'also add tests', steered: true, at: 10_000 },
      ...tool('b', 20_000),
      { kind: 'text', text: 'done!', at: 40_000 },
      { kind: 'result', isError: false, text: '', costUsd: null, at: 41_000 },
    ]),
    false,
    false,
  )
  assert.deepEqual(
    rows.map((r) => (r.kind === 'user' ? `user:${r.text}` : r.kind)),
    ['user:go', 'summary', 'user:also add tests', 'summary', 'text'],
  )
  assert.equal(rows[1].label, 'Worked for 40s')
  assert.equal(rows[3].label, 'Continued for 31s')
})

test('a message steered in too late for its turn heads the work done for it', () => {
  const rows = foldTurns(
    transcript([
      { kind: 'user', text: 'where do things stand?', at: 1_000 },
      { kind: 'user', text: 'fix the header', steered: true, at: 2_000 },
      { kind: 'text', text: 'Everything is in place.', at: 3_000 },
      { kind: 'result', isError: false, text: '', costUsd: null, at: 4_000 },
      ...tool('a', 5_000),
      { kind: 'text', text: 'Fixed.', at: 9_000 },
      { kind: 'result', isError: false, text: '', costUsd: null, at: 10_000 },
    ]),
    false,
    false,
  )
  assert.deepEqual(
    rows.map((r) => (r.kind === 'user' || r.kind === 'text' ? `${r.kind}:${r.text}` : r.kind)),
    ['user:where do things stand?', 'text:Everything is in place.', 'user:fix the header', 'summary', 'text:Fixed.'],
  )
})

test('updates stay with the message they were sent with, whether it opened the turn or came in late', () => {
  const report = { kind: 'user', text: '[Sub-agent "Map" finished]\nMapped.', steered: true, joined: true, at: 2_100 }
  const run = (events) =>
    foldTurns(transcript(events), false, false).map((r) =>
      r.kind === 'user' || r.kind === 'text' ? r.text : r.kind === 'report' ? r.name : r.kind,
    )
  const work = [
    { kind: 'text', text: 'Done.', at: 3_000 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: 4_000 },
    { kind: 'text', text: 'More.', at: 9_000 + LATER },
    { kind: 'result', isError: false, text: '', costUsd: null, at: 10_000 + LATER },
  ]
  const opened = run([{ kind: 'user', text: 'Go', at: 2_000 }, report, ...work])
  assert.ok(opened.indexOf('Map') < opened.indexOf('Done.'))
  const late = run([
    { kind: 'user', text: 'Go', at: 1_000 },
    { kind: 'user', text: 'Fix it', steered: true, at: 2_000 },
    report,
    ...work,
  ])
  assert.ok(late.indexOf('Done.') < late.indexOf('Fix it'))
  assert.ok(late.indexOf('Fix it') < late.indexOf('Map') && late.indexOf('Map') < late.indexOf('More.'))
  // Carried on soon after, the first answer folds, and the update still sits right under the message it came with.
  const soon = work.map((event, at) => (at < 2 ? event : { ...event, at: event.at - LATER }))
  const carried = run([{ kind: 'user', text: 'Go', at: 2_000 }, report, ...soon])
  assert.deepEqual(carried, ['Go', 'Map', 'summary', 'More.'])
})

test('work left on the host folds into its turn and counts as the work it stands for', () => {
  const run = (steps) =>
    foldTurns(
      transcript([
        { kind: 'user', text: 'Go', at: 1_000 },
        { kind: 'user', text: 'Also this', steered: true, at: 2_000 },
        { kind: 'earlier-work', from: 3, to: 6, steps, at: 2_500 },
        { kind: 'text', text: 'Done.', at: 3_000 },
        { kind: 'result', isError: false, text: '', costUsd: null, at: 4_000 },
        { kind: 'earlier-work', from: 9, to: 12, steps: 2, at: 5_000 + LATER },
        { kind: 'text', text: 'More.', at: 6_000 + LATER },
        { kind: 'result', isError: false, text: '', costUsd: null, at: 7_000 + LATER },
      ]),
      false,
      false,
    )
  const texts = (rows) => rows.flatMap((r) => (r.kind === 'user' || r.kind === 'text' ? [r.text] : []))
  assert.deepEqual(texts(run(2)), ['Go', 'Also this', 'Done.', 'More.'])
  assert.deepEqual(texts(run(0)), ['Go', 'Done.', 'Also this', 'More.'])
  const folded = run(2).flatMap((r) => (r.kind === 'summary' ? r.items : []))
  assert.deepEqual(
    folded.filter((r) => r.kind === 'earlier-work').map((r) => r.steps),
    [2, 2],
  )
})

test('the same error or notice back to back reads once with its count, as on the desktop', () => {
  const items = transcript([
    { kind: 'user', text: 'go', at: 1_000 },
    { kind: 'error', message: 'Overloaded', at: 2_000 },
    { kind: 'state', state: 'failed', at: 2_100 },
    { kind: 'error', message: 'Overloaded', at: 3_000 },
    { kind: 'error', message: 'Overloaded', at: 4_000 },
    { kind: 'recovery', state: 'resumed', at: 5_000 },
    { kind: 'recovery', state: 'resumed', at: 6_000 },
    { kind: 'error', message: 'Overloaded', at: 7_000 },
  ])
  const shown = items.filter((item) => item.kind !== 'end')
  assert.deepEqual(
    shown.map((item) => [item.kind, item.at, item.repeats ?? 1]),
    [
      ['user', 1_000, 1],
      ['error', 2_000, 3],
      ['note', 5_000, 2],
      ['error', 7_000, 1],
    ],
  )
  // The first keeps its id, so the row on screen and its place in the list stay put.
  assert.equal(shown[1].id, 'event-1')
})

test('Try again that failed the same way counts on one row, and only the error the thread ended on offers it', () => {
  const failed = (text, at) => [
    { kind: 'result', isError: true, text, costUsd: null, at },
    { kind: 'state', state: 'failed', at },
  ]
  const retry = (at) => ({ kind: 'user', text: RESUME_PROMPT, at })
  const once = [{ kind: 'user', text: 'go', at: 1_000 }, ...failed('Location not found', 2_000)]
  const thrice = transcript([
    ...once,
    retry(3_000),
    ...failed('Location not found', 4_000),
    retry(5_000),
    ...failed('Location not found', 6_000),
  ])
  const shown = foldTurns(thrice, false, false).filter((item) => item.kind !== 'end')
  assert.deepEqual(
    shown.map((item) => [item.kind, item.repeats ?? 1]),
    [
      ['user', 1],
      ['error', 3],
    ],
  )
  assert.equal(endingError(thrice), shown[1].id)
  const moved = transcript([...once, { kind: 'user', text: 'again', at: 3_000 }, ...failed('Another reason', 4_000)])
  assert.equal(endingError(moved), moved.findLast((item) => item.kind === 'error').id)
  assert.equal(endingError(transcript([...once, { kind: 'user', text: 'again', at: 3_000 }])), undefined)
})

test('goal notes with no work between read as their net change', () => {
  const goal = (patch = {}) => ({
    id: 'g',
    objective: 'Ship it',
    status: 'active',
    turns: 0,
    reason: '',
    updatedAt: 1,
    ...patch,
  })
  const notes = transcript([
    { kind: 'user', text: 'go', at: 1_000 },
    { kind: 'goal', goal: goal() },
    { kind: 'goal', goal: goal({ objective: 'Ship it today' }) },
    { kind: 'text', text: 'on it', at: 2_000 },
    { kind: 'goal', goal: goal({ objective: 'Ship it today', status: 'paused' }) },
    { kind: 'goal', goal: goal({ objective: 'Ship it today', status: 'active' }) },
  ]).filter((item) => item.kind === 'note')
  assert.deepEqual(
    notes.map((note) => [note.goalNote, note.objective]),
    [['set', 'Ship it today']],
  )
})

const helper = (status, patch = {}) => ({ kind: 'agent', agentId: 'reviewer', name: 'Reviewer', status, ...patch })
const summaries = (rows) => rows.filter((r) => r.kind === 'summary')

test('the outcome waits until the thread has stopped: a turn with its result in keeps counting while work goes on', () => {
  const settled = summaries(foldTurns(transcript(finished), false, false))[0]
  assert.equal(settled.label, 'Worked for 1m 5s')
  assert.equal(settled.running, undefined)
  // The agent picked the work up again and has shown nothing new yet.
  assert.deepEqual(summaries(foldTurns(transcript(finished), true, false))[0].running, {
    since: 1_000,
    text: 'Working for {0}',
  })
  // Sub-agents the turn started are still running after the main agent's result.
  const waiting = [finished[0], helper('running', { startedAt: 1_500 }), ...finished.slice(1)]
  assert.deepEqual(summaries(foldTurns(transcript(waiting), false, false))[0].running, {
    since: 1_000,
    text: 'Working for {0}',
  })
  // A background command does not hold the turn open.
  const beside = [finished[0], helper('running', { taskType: 'local_bash', background: true }), ...finished.slice(1)]
  assert.equal(summaries(foldTurns(transcript(beside), false, false))[0].running, undefined)
  // A stopped turn stays stopped, and an earlier turn is done whatever the thread does next.
  const stopped = [...finished.slice(0, -1), { kind: 'result', isError: false, text: 'interrupted', costUsd: null }]
  assert.equal(summaries(foldTurns(transcript(stopped), true, false))[0].running, undefined)
  const next = [...waiting, { kind: 'user', text: 'next', at: 70_000 }, { kind: 'text', text: 'ok', at: 71_000 }]
  assert.equal(summaries(foldTurns(transcript(next), true, false))[0].running, undefined)
})

test('a background command the agent is waiting on keeps the last turn working until it ends', () => {
  const command = { agentId: 'tests', name: 'pnpm test', taskType: 'local_bash', background: true, startedAt: 1_500 }
  const fold = (events, awaited) => summaries(foldTurns(transcript(events), false, false, undefined, awaited))[0]
  assert.deepEqual(fold(finished, [{ ...command, status: 'running', awaited: true }]).running, {
    since: 1_000,
    text: 'Working for {0}',
  })
  // One left running beside the turn, or restored without a process, does not hold it.
  assert.equal(fold(finished, [{ ...command, status: 'running' }]).running, undefined)
  assert.equal(fold(finished, [{ ...command, status: 'running', awaited: true, recovered: true }]).running, undefined)
  // Once it ends the turn settles, and lasted until then.
  const ended = fold(finished, [{ ...command, status: 'completed', awaited: true, endedAt: 301_000 }])
  assert.equal(ended.running, undefined)
  assert.equal(ended.label, 'Worked for 5m')
})

test('a turn lasted until the sub-agents it started were done, never past the turn after it', () => {
  const reviewed = [finished[0], helper('completed', { startedAt: 1_500, endedAt: 301_000 }), ...finished.slice(1)]
  assert.equal(summaries(foldTurns(transcript(reviewed), false, false))[0].label, 'Worked for 5m')
  const next = [...reviewed, { kind: 'user', text: 'next', at: 121_000 }, { kind: 'text', text: 'ok', at: 122_000 }]
  assert.equal(summaries(foldTurns(transcript(next), false, false))[0].label, 'Worked for 2m')
})

test('work the agent picked up by itself soon after continues its turn; long after, it is its own outcome', () => {
  const events = (gap) => [
    ...finished,
    { kind: 'thinking', text: 'The checks finished', at: 70_000 + gap },
    ...tool('b', 72_000 + gap),
    { kind: 'text', text: 'They passed.', at: 90_000 + gap },
    { kind: 'result', isError: false, text: '', costUsd: null, at: 91_000 + gap },
  ]
  // A background command ending a few seconds after the turn: one clock and one row for the whole turn, the new steps
  // inside it and only the latest reply below.
  const soon = foldTurns(transcript(events(0)), false, false)
  assert.deepEqual(
    summaries(soon).map((r) => r.label),
    ['Worked for 1m 30s'],
  )
  assert.deepEqual(
    soon.filter((r) => r.kind === 'text').map((r) => r.text),
    ['They passed.'],
  )
  assert.deepEqual(
    summaries(foldTurns(transcript(events(LATER)), false, false)).map((r) => r.label),
    ['Worked for 1m 5s', 'Worked for 21s'],
  )
  assert.deepEqual(summaries(foldTurns(transcript(events(LATER)), true, false))[1].running, {
    since: 70_000 + LATER,
    text: 'Working for {0}',
  })
})

test("several wakes in a row stay in the turn's one row, and what the agent said while it waited folds into it", () => {
  const wake = (at) => [
    { kind: 'thinking', text: 'A command finished', at },
    ...tool(`w${at}`, at + 1_000),
    { kind: 'text', text: `Update at ${at}`, at: at + 2_000 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: at + 3_000 },
  ]
  const rows = foldTurns(transcript([...finished, ...wake(70_000), ...wake(80_000), ...wake(90_000)]), false, false)
  assert.deepEqual(
    summaries(rows).map((r) => r.label),
    ['Worked for 1m 32s'],
  )
  const texts = rows.filter((r) => r.kind === 'text').map((r) => r.text)
  assert.ok(texts.includes('Update at 90000'))
  assert.ok(!texts.includes('Update at 70000'))
})

test('status lines carry the mark of what they are about, as the desktop rows do', () => {
  const notes = transcript([
    { kind: 'compaction', state: 'completed', beforeTokens: 969_878, afterTokens: 23_487, at: 1_000 },
    { kind: 'recovery', state: 'resumed', at: 2_000 },
    { kind: 'background-terminal-stop', command: 'pnpm dev', at: 3_000 },
    { kind: 'background-command-end', commandId: 'b', command: 'pnpm test', failed: false, at: 4_000 },
    { kind: 'background-command-end', commandId: 'c', command: 'pnpm lint', failed: true, at: 5_000 },
  ]).filter((item) => item.kind === 'note')
  assert.deepEqual(
    notes.map((note) => [note.title, note.icon]),
    [
      ['Compacted · 970K → 23K', 'compaction'],
      ['Resumed after restart', 'recovery'],
      ['Stop requested: pnpm dev', 'stop'],
      ['Command finished: pnpm test', 'command'],
      ['Command failed: pnpm lint', 'command'],
    ],
  )
})

test("Ramu's own /compact shows only as its divider, which says it was automatic", () => {
  const items = transcript([
    {
      kind: 'user',
      text: '/compact',
      from: { kind: 'ramu', title: 'Compacted this idle thread', asked: true, compaction: true },
      at: 1_000,
    },
    { kind: 'compaction', state: 'completed', automatic: true, beforeTokens: 288_000, afterTokens: 18_000, at: 2_000 },
    { kind: 'user', text: '/compact', at: 3_000 },
    { kind: 'compaction', state: 'completed', beforeTokens: 40_000, afterTokens: 9_000, at: 4_000 },
  ])
  assert.deepEqual(
    items.map((item) => [item.kind, item.kind === 'note' ? item.title : item.text]),
    [
      ['note', 'Compacted automatically · 288K → 18K'],
      ['user', '/compact'],
      ['note', 'Compacted · 40K → 9K'],
    ],
  )
})

test('a background command that ended well joins the tools around it; a failed one, a stop and a goal do not', () => {
  const call = (id) => ({ kind: 'tool', id, status: 'completed' })
  const note = (id, rest) => ({ kind: 'note', id, title: id, ...rest })
  const command = (state) => note(state, { command: { text: 'pnpm test', state } })
  const grouped = groupTools([
    call('a'),
    command('finished'),
    { kind: 'thinking', id: 't', text: 'Next' },
    call('b'),
    command('failed'),
    call('c'),
    command('stop'),
    note('goal', { goalNote: 'set' }),
  ])
  assert.deepEqual(
    grouped.map((item) => item.id),
    ['a', 'failed', 'c', 'stop', 'goal'],
  )
  assert.deepEqual(
    grouped[0].entries.map((entry) => entry.id),
    ['a', 'finished', 't', 'b'],
  )
  assert.deepEqual(
    grouped[0].tools.map((tool) => tool.id),
    ['a', 'b'],
  )
  assert.deepEqual(groupTools([command('finished')]), [command('finished')])
})

test('thoughts back to back fold into the first, which keeps its id and reads all of them', () => {
  const thought = (id, text) => ({ kind: 'thinking', id, text })
  const call = { kind: 'tool', id: 'read', status: 'completed' }
  assert.deepEqual(groupTools([thought('a', 'First.'), thought('b', 'Second.')]), [thought('a', 'First.\n\nSecond.')])
  // A call between two thoughts keeps them apart.
  const [group] = groupTools([thought('a', 'First.'), thought('b', 'Second.'), call, thought('c', 'Third.')])
  assert.deepEqual(
    group.entries.map((entry) => [entry.id, entry.text]),
    [
      ['a', 'First.\n\nSecond.'],
      ['read', undefined],
      ['c', 'Third.'],
    ],
  )
})

test('a goal carrying on by itself leaves a steered message, and its "Continued for", in the turn it arrived in', () => {
  const goal = (turns, at) => ({
    kind: 'goal',
    goal: { id: 'g', objective: 'Ship it', status: 'active', turns, reason: '', updatedAt: at },
    at,
  })
  const steered = [
    { kind: 'user', text: 'go', at: 1_000 },
    ...tool('a', 2_000),
    { kind: 'user', text: 'also add tests', steered: true, at: 10_000 },
    { kind: 'thinking', text: 'Adding them too', at: 12_000 },
    { kind: 'text', text: 'done!', at: 40_000 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: 41_000 },
  ]
  const shape = (rows) => rows.map((r) => (r.kind === 'summary' ? r.label : r.kind === 'user' ? r.text : r.kind))
  const before = ['go', 'Worked for 40s', 'also add tests', 'Continued for 31s', 'text']
  assert.deepEqual(shape(foldTurns(transcript(steered), false, false)), before)
  // The goal saves its next turn, then works on it: the steer stays put, and the goal's work is its own.
  const carried = [...steered, goal(1, 45_000), ...tool('b', 50_000), { kind: 'text', text: 'more', at: 60_000 }]
  // The goal's first save reads as "Goal set" where it happened.
  assert.deepEqual(shape(foldTurns(transcript(carried), true, false)), [...before, 'note', 'Working', 'tool', 'text'])
  const settled = [...carried, { kind: 'result', isError: false, text: '', costUsd: null, at: 61_000 }]
  assert.deepEqual(shape(foldTurns(transcript(settled), false, false)), [...before, 'note', 'Worked for 11s', 'text'])
  // Sub-agents started after the steer acted on it too, as the desktop reads it.
  const helped = [...steered.slice(0, 4), helper('completed'), ...steered.slice(5), ...tool('b', 50_000)]
  const kinds = foldTurns(transcript(helped), true, false).map((r) => (r.kind === 'user' ? r.text : r.kind))
  assert.ok(kinds.indexOf('also add tests') < kinds.indexOf('text'))
  // Without a goal, work after the answer is the provider running the late message as its next turn, as before.
  const late = [...steered, ...tool('b', 50_000)]
  assert.deepEqual(shape(foldTurns(transcript(late), true, false)), [
    'go',
    'Worked for 40s',
    'text',
    'also add tests',
    'Working',
    'tool',
  ])
})

test('an answered question stays in view with its answer after the turn, as on the desktop', () => {
  const question = { id: 'pick', question: 'Which one?', header: 'Pick', multiSelect: false, options: [] }
  const rows = foldTurns(
    transcript([
      finished[0],
      ...tool('a', 3_000),
      { kind: 'question', requestId: 'q', questions: [question], at: 4_000 },
      { kind: 'question-state', requestId: 'q', answers: { pick: 'The first' }, at: 5_000 },
      { kind: 'request-resolved', requestId: 'q', outcome: 'answered', at: 5_000 },
      ...finished.slice(3),
    ]),
    false,
    false,
  )
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['user', 'summary', 'question', 'text'],
  )
  assert.deepEqual(rows[2].answers, { pick: 'The first' })
})

test('a drafted review leaves a card that opens the pull request, in view after the turn', () => {
  const draft = { kind: 'review-draft', url: 'https://x/pr/7', number: 7, repoId: 'repo', drafts: 'review', at: 4_000 }
  const rows = foldTurns(transcript([finished[0], ...tool('a', 3_000), draft, ...finished.slice(3)]), false, false)
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['user', 'summary', 'review-draft', 'text'],
  )
  assert.deepEqual(
    { url: rows[2].url, repoId: rows[2].repoId, number: rows[2].number },
    { url: 'https://x/pr/7', repoId: 'repo', number: 7 },
  )
})

test("a turn's answer stays visible under the fold when a report card or a tool arrives after it", () => {
  const report = (at, steered = false) => ({
    kind: 'user',
    text: 'Polish',
    at,
    ...(steered ? { steered } : {}),
    from: { kind: 'thread-report', taskId: 'polish', title: 'Polish', outcome: 'needs-input' },
  })
  const result = (at) => ({ kind: 'result', isError: false, text: '', costUsd: null, at })
  const visible = (rows) => rows.filter((row) => row.kind !== 'summary').map((row) => row.text ?? row.kind)
  // While the turn ran: the report card arrived after the answer, before the result, and a tool ran after both.
  const within = foldTurns(
    transcript([...finished.slice(0, -1), report(65_500, true), ...tool('late', 65_800), result(66_000)]),
    false,
    false,
  )
  assert.deepEqual(visible(within), ['go', 'done!', 'Polish'])
  assert.equal(summaries(within)[0].label, 'Worked for 1m 5s')
  // Soon after the result, carrying the turn on: the answer still shows, then the report card in the open.
  const after = foldTurns(transcript([...finished, report(70_000), result(71_000)]), false, false)
  assert.deepEqual(visible(after), ['go', 'done!', 'Polish'])
  assert.deepEqual(
    summaries(after).map((row) => row.label),
    ['Worked for 1m 10s'],
  )
})

test('a sub-agent reads as its helper row where it started, not as a tool row, and folds with the turn once done', () => {
  const brief = { description: 'Find callers', prompt: 'Find every caller', subagent_type: 'Explore' }
  const task = {
    kind: 'agent',
    agentId: 'callers',
    toolUseId: 'call-agent',
    name: 'Find callers',
    agentType: 'Explore',
    taskType: 'local_agent',
    status: 'running',
    startedAt: 4_000,
  }
  const started = [
    { kind: 'user', text: 'go', at: 1_000 },
    ...tool('a', 2_000),
    { kind: 'tool-use', toolUseId: 'call-agent', name: 'Agent', summary: 'Find callers', input: JSON.stringify(brief) },
    { ...task, at: 4_000 },
    { kind: 'text', text: 'Searching.', agentId: 'callers', at: 5_000 },
  ]
  const working = groupTools(foldTurns(transcript(started), true, false))
  assert.ok(!working.some((row) => row.kind === 'tool' && row.id === 'call-agent'))
  assert.deepEqual(
    working.flatMap((row) => (row.kind === 'summary' ? [] : [row.kind])),
    ['user', 'tool', 'agents'],
  )
  const done = [
    ...started,
    { ...task, status: 'completed', summary: 'Three callers', endedAt: 30_000, at: 30_000 },
    { kind: 'tool-result', toolUseId: 'call-agent', isError: false, summary: 'done', at: 30_500 },
    { kind: 'text', text: 'Editing now.', at: 31_000 },
    { kind: 'result', isError: false, text: 'Editing now.', costUsd: null, at: 32_000 },
  ]
  const turn = foldTurns(transcript(done), false, false)
  const summary = summaries(turn)[0]
  assert.equal(summary.label.startsWith('Worked for'), true)
  assert.deepEqual(
    summary.items.map((row) => row.kind),
    ['tool', 'agents'],
  )
  // A failed start has no helper to stand for it, so its call stays.
  const failed = transcript([
    { kind: 'user', text: 'go', at: 1_000 },
    { kind: 'tool-use', toolUseId: 'call-agent', name: 'Agent', summary: 'Find callers', input: JSON.stringify(brief) },
    { kind: 'tool-result', toolUseId: 'call-agent', isError: true, summary: 'Agent type not found' },
  ])
  assert.ok(failed.some((row) => row.kind === 'tool' && row.id === 'call-agent'))
})

test('while a wake runs, the work before it stays folded and the reply the person read stays in view', () => {
  const wake = [
    { kind: 'thinking', text: 'The tests finished', at: 70_000 },
    { kind: 'tool-use', toolUseId: 'w', name: 'Bash', title: 'run w', summary: 'w', toolKind: 'execute', at: 71_000 },
  ]
  const rows = foldTurns(transcript([...finished, ...wake]), true, false)
  const [summary] = summaries(rows)
  assert.deepEqual(
    summary.items.map((r) => r.kind),
    ['text', 'tool'],
  )
  assert.deepEqual(summary.running, { since: 1_000, text: 'Working for {0}' })
  const done = rows.findIndex((r) => r.kind === 'text' && r.text === 'done!')
  assert.ok(done > rows.indexOf(summary))
  // The wake's own steps come after the reply, as they arrive.
  assert.ok(rows.slice(done + 1).some((r) => r.kind === 'tool' || r.kind === 'tools'))
})

test('a wake that asks the person something keeps its question in view inside the one row', () => {
  const events = [
    ...finished,
    { kind: 'text', text: 'Tests passed. Deploy now?', at: 71_000 },
    {
      kind: 'permission-request',
      requestId: 'q',
      toolName: 'Bash',
      title: 'Deploy',
      input: 'pnpm deploy',
      options: [],
      at: 72_000,
    },
  ]
  const rows = foldTurns(transcript(events), false, true)
  assert.equal(summaries(rows).length, 1)
  assert.ok(rows.some((r) => r.kind === 'permission'))
  assert.ok(rows.some((r) => r.kind === 'text' && r.text === 'Tests passed. Deploy now?'))
})

test('a missing result never infers stopped: idle stays Worked for, busy/awaited stay working, real stop/failure say so', () => {
  const noResult = [
    { kind: 'user', text: 'build android', at: 0 },
    ...tool('gradle', 60_000),
    { kind: 'text', text: 'Started the Gradle build.', at: 720_000 },
  ]
  // Last turn with no result while idle (e.g. provider omitted result or idle state arrived without result).
  const idle = summaries(foldTurns(transcript(noResult), false, false))[0]
  assert.equal(idle.label, 'Worked for 12m')
  assert.equal(idle.running, undefined)
  const idleState = summaries(
    foldTurns(
      transcript([...noResult, { kind: 'state', state: 'idle', at: 720_000 }]),
      false,
      false,
      undefined,
      [],
      false,
      'idle',
    ),
  )[0]
  assert.equal(idleState.label, 'Worked for 12m')
  assert.equal(idleState.running, undefined)

  // Catching up while the thread is still busy keeps the turn live and unfolded.
  const catchingUpBusy = foldTurns(transcript(noResult), true, false)
  assert.deepEqual(catchingUpBusy[1].running, { since: 0, text: 'Working for {0}' })
  assert.deepEqual(catchingUpBusy[1].items, [])
  // Catching up with a history cut (no opening user event yet) while idle shows neutral Worked, never Stopped.
  const catchingUpCut = summaries(foldTurns(transcript(noResult.slice(1)), false, false))[0]
  assert.equal(catchingUpCut.label, 'Worked')

  // Waiting on a background command while idle and without a result keeps the turn working.
  const gradle = {
    agentId: 'gradle-1',
    name: './gradlew assembleRelease',
    taskType: 'local_bash',
    background: true,
    awaited: true,
    startedAt: 60_000,
  }
  const waiting = summaries(
    foldTurns(transcript(noResult), false, false, undefined, [{ ...gradle, status: 'running' }]),
  )[0]
  assert.deepEqual(waiting.running, { since: 0, text: 'Working for {0}' })
  // Once that background command finishes, the turn settles with its full duration.
  const settledAfterBuild = summaries(
    foldTurns(transcript(noResult), false, false, undefined, [{ ...gradle, status: 'completed', endedAt: 900_000 }]),
  )[0]
  assert.equal(settledAfterBuild.running, undefined)
  assert.equal(settledAfterBuild.label, 'Worked for 15m')

  // Real stop: state: 'stopped' end marker, explicit thread state 'stopped', or interrupted result.
  const stoppedMarker = summaries(
    foldTurns(transcript([...noResult, { kind: 'state', state: 'stopped', at: 720_000 }]), false, false),
  )[0]
  assert.equal(stoppedMarker.label, 'Stopped after 12m')
  const stoppedThread = summaries(
    foldTurns(transcript(noResult), false, false, undefined, [{ ...gradle, status: 'running' }], false, 'stopped'),
  )[0]
  assert.equal(stoppedThread.label, 'Stopped after 12m')
  assert.equal(stoppedThread.running, undefined)
  const stoppedResult = summaries(
    foldTurns(
      transcript([...noResult, { kind: 'result', isError: false, text: 'interrupted', costUsd: null, at: 720_000 }]),
      false,
      false,
    ),
  )[0]
  assert.equal(stoppedResult.label, 'Stopped after 12m')

  // Real failure: state: 'failed', error event, thread state 'failed', or failed result.
  const failedMarker = summaries(
    foldTurns(transcript([...noResult, { kind: 'state', state: 'failed', at: 720_000 }]), false, false),
  )[0]
  assert.equal(failedMarker.label, 'Failed after 12m')
  const failedError = summaries(
    foldTurns(transcript([...noResult, { kind: 'error', message: 'OOM', at: 720_000 }]), false, false),
  )[0]
  assert.equal(failedError.label, 'Failed after 12m')
  const failedThread = summaries(foldTurns(transcript(noResult), false, false, undefined, [], false, 'failed'))[0]
  assert.equal(failedThread.label, 'Failed after 12m')
  const failedResult = summaries(
    foldTurns(
      transcript([...noResult, { kind: 'result', isError: true, text: 'Network error', costUsd: null, at: 720_000 }]),
      false,
      false,
    ),
  )[0]
  assert.equal(failedResult.label, 'Failed after 12m')
})

/** A long thread's rows as the store holds them: each update keeps the objects of rows that did not change. */
function growingThread(seed) {
  let state = seed
  const pick = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32
  const events = []
  let now = 0
  const add = (event) => events.push({ ...event, at: (now += 1_000 + Math.floor(pick() * 300_000)) })
  const steps = []
  for (let n = 0; n < 160; n++) {
    const r = pick()
    if (r < 0.1) add({ kind: 'user', text: `do ${n}` })
    else if (r < 0.14) add({ kind: 'user', text: `also ${n}`, steered: true })
    else if (r < 0.18)
      add({
        kind: 'user',
        text: `report ${n}`,
        from: { kind: 'thread-report', taskId: `t${n}`, title: 'Other', outcome: 'completed' },
      })
    else if (r < 0.2)
      add({ kind: 'user', text: 'checks passed', from: { kind: 'ramu', title: 'Checks', continues: true } })
    else if (r < 0.35) add({ kind: 'text', text: `reply ${n}` })
    else if (r < 0.42) add({ kind: 'thinking', text: `hmm ${n}` })
    else if (r < 0.65) {
      add({ kind: 'tool-use', toolUseId: `c${n}`, name: 'Bash', title: `ls ${n}`, summary: 'ls', toolKind: 'execute' })
      if (pick() < 0.85) add({ kind: 'tool-result', toolUseId: `c${n}`, summary: 'ok', isError: pick() < 0.1 })
    } else if (r < 0.66)
      add({ kind: 'background-command-end', commandId: `b${n}`, command: 'npm test', failed: pick() < 0.3 })
    else if (r < 0.7) add({ kind: 'error', message: 'Provider overloaded' })
    else if (r < 0.85) {
      const stop = pick()
      add(
        stop < 0.1
          ? { kind: 'result', isError: true, text: 'broke' }
          : stop < 0.2
            ? { kind: 'result', isError: false, text: 'interrupted' }
            : { kind: 'result', isError: false, text: '', costUsd: null },
      )
      if (pick() < 0.5) add({ kind: 'state', state: 'idle' })
    } else if (r < 0.9)
      add({
        kind: 'agent',
        agentId: `a${n}`,
        toolUseId: `c${n - 1}`,
        name: 'Explore',
        status: pick() < 0.5 ? 'running' : 'completed',
        startedAt: now - 5_000,
        ...(pick() < 0.5 ? { endedAt: now + 400_000 } : {}),
      })
    else add({ kind: 'plan', entries: [{ content: 'a', status: pick() < 0.5 ? 'completed' : 'pending' }] })
    steps.push(
      transcript(
        events,
        events.map((_, index) => index + 1),
      ),
    )
  }
  return { steps, pick, now: () => now }
}

test('folding again keeps the rows of turns that did not change, and folds as a fresh fold does', () => {
  let kept = 0
  for (const seed of [1, 2, 3, 4, 5]) {
    const { steps, pick, now } = growingThread(seed)
    // A command the turns waited on, ended after their results or before, which can stretch how long they took.
    const awaited = (end) => [
      { agentId: 'cmd', name: 'tests', taskType: 'local_bash', awaited: true, status: 'completed', endedAt: end },
    ]
    let items = []
    let before = []
    for (const next of steps) {
      // As the store shares rows: an unchanged row keeps its object.
      const byId = new Map(items.map((item) => [item.id, item]))
      items = next.map((item) => {
        const old = byId.get(item.id)
        return old && JSON.stringify(old) === JSON.stringify(item) ? old : item
      })
      // The same rows fold again as the thread's state, language or awaited commands change.
      for (let again = 0; again < 3; again++) {
        // Sometimes only the latest turns are loaded, so the same turns sit at other places.
        const shown = pick() < 0.3 ? items.slice(Math.floor(pick() * items.length)) : items
        const live = pick() < 0.5
        const state = [undefined, 'idle', 'failed', 'stopped'][Math.floor(pick() * 4)]
        const say = pick() < 0.5 ? undefined : (text) => `~${text}`
        const waited = pick() < 0.3 ? awaited(now() + (pick() < 0.5 ? 200_000 : -50_000)) : undefined
        const args = [live, !live && pick() < 0.2, say, waited, pick() < 0.2, state]
        const folded = foldTurns(shown, ...args)
        assert.deepEqual(folded, foldTurns(structuredClone(shown), ...args))
        // A summary row is made anew by each fold, so one seen again was kept.
        kept += folded.filter((row) => row.kind === 'summary' && before.includes(row)).length
        before = folded
      }
    }
  }
  assert.ok(kept > 100, `${kept} summary rows kept`)
})

test('a finished command closing one turn and a failed call opening the next read as one group of work', () => {
  const later = 20 * 60_000
  const events = [
    { kind: 'user', text: 'test it', at: 1_000 },
    { kind: 'text', text: 'Started the tests.', at: 2_000 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: 3_000 },
    { kind: 'background-command-end', commandId: 'b1', command: 'npm test', failed: false, at: 4_000 },
    // Long after the result, so it starts a turn of its own.
    ...tool('next', later, true),
    { kind: 'text', text: 'It failed.', at: later + 1_000 },
    { kind: 'result', isError: false, text: '', costUsd: null, at: later + 2_000 },
  ]
  const items = transcript(events)
  // Folding again reuses the first turn's rows, and still groups across it.
  for (const rows of [foldTurns(items, false, false), foldTurns(items, false, false)])
    assert.deepEqual(
      rows.map((row) => [row.kind, row.entries?.map((entry) => entry.kind)]),
      [
        ['user', undefined],
        ['text', undefined],
        ['tools', ['note', 'tool']],
        ['text', undefined],
      ],
    )
})

test('a running turn under a goal says so at its top, and says Last known of it too', () => {
  const running = [{ kind: 'user', text: 'ask', at: 1_000 }, ...tool('a', 1_100)]
  const top = foldTurns(transcript(running), true, false, undefined, [], false, undefined, [], true).find(
    (row) => row.kind === 'summary' && row.running,
  )
  assert.equal(top.label, 'Working on goal')
  assert.equal(top.running.text, 'Working on goal for {0}')
})

test('a compaction in the middle of the work folds with it, and a model change there stays in view', () => {
  const settings = { provider: 'codex', model: 'gpt-5.5', access: 'auto' }
  const rows = foldTurns(
    transcript([
      { kind: 'user', text: 'go', at: 1_000 },
      ...tool('a', 2_000),
      {
        kind: 'settings',
        settings,
        previous: { ...settings, provider: 'claude-code', model: 'opus' },
        reason: '',
        handoff: false,
        at: 3_000,
      },
      { kind: 'compaction', state: 'completed', beforeTokens: 373_000, afterTokens: 16_000, at: 4_000 },
      ...tool('b', 5_000),
      { kind: 'text', text: 'done!', at: 6_000 },
      { kind: 'result', isError: false, text: '', costUsd: null, at: 7_000 },
      { kind: 'compaction', state: 'completed', beforeTokens: 90_000, afterTokens: 9_000, at: 8_000 },
    ]),
    false,
    false,
  )
  const events = (items) => items.flatMap((item) => (item.divider ? [item.divider.kind] : []))
  assert.equal(rows.filter((row) => row.kind === 'summary').length, 1)
  assert.deepEqual(events(rows.find((row) => row.kind === 'summary').items), ['compaction'])
  assert.deepEqual(events(rows), ['settings', 'compaction'])
})

const EIGHT_HOURS = 8 * 3_600_000
const asked = [
  { kind: 'user', text: 'go', at: 1_000 },
  { kind: 'text', text: 'looking', at: 2_000 },
  { kind: 'turn-pause', why: 'person', from: 878_000, at: 878_000 },
]
const foldPaused = (events, live, waiting, awaited = []) =>
  foldTurns(
    transcript(events),
    live,
    waiting,
    undefined,
    awaited,
    false,
    undefined,
    [],
    false,
    false,
    turnPauses(events),
  )

test('a turn that waits for the person stands still at what it worked, then counts on from there', () => {
  const waiting = foldPaused(asked, false, true)[1]
  assert.equal(waiting.label, 'Waiting for you · worked 14m 37s')
  assert.equal(waiting.asks, true)
  assert.equal(waiting.running, undefined)
  const answered = [...asked.slice(0, 2), { ...asked[2], to: 878_000 + EIGHT_HOURS }]
  assert.deepEqual(foldPaused(answered, true, false)[1].running, {
    since: 1_000 + EIGHT_HOURS,
    text: 'Working for {0}',
  })
})

test('a finished turn leaves its waits out of its time and tells them on press and hold', () => {
  const end = 1_321_000 + EIGHT_HOURS
  const events = [
    ...asked.slice(0, 2),
    ...tool('a', 3_000),
    { ...asked[2], to: 878_000 + EIGHT_HOURS },
    { kind: 'text', text: 'done!', at: end },
    { kind: 'result', isError: false, text: '', costUsd: null, at: end },
  ]
  const [, summary] = foldPaused(events, false, false)
  assert.equal(summary.label, 'Worked for 22m')
  assert.equal(summary.waited, 'Waited for you 8h')
  // A turn its host recorded no waits for keeps its whole time, with nothing more to tell.
  const old = foldPaused(
    events.filter((event) => event.kind !== 'turn-pause'),
    false,
    false,
  )[1]
  assert.equal(old.label, 'Worked for 8h 22m')
  assert.equal(old.waited, undefined)
})

test('a turn held by its host reads Paused, and stands still too', () => {
  const held = [...asked.slice(0, 2), { ...asked[2], why: 'room' }]
  assert.deepEqual(foldPaused(held, true, false)[1].running, {
    since: 1_000,
    worked: 877_000,
    text: 'Paused · worked {0}',
  })
})

test('a question beside a sub-agent still at work does not stop the clock', () => {
  const helper = { id: 'h', taskType: 'local_agent', name: 'Helper', status: 'running', startedAt: 2_500 }
  const [, row] = foldPaused(asked.slice(0, 2), false, true, [helper])
  assert.equal(row.running?.text, 'Working for {0}')
  assert.equal(row.asks, undefined)
})
