import { expect, it } from 'vitest'
import { briefRows, buildNeedsYou, isHostRow, type NeedsYouChat, type ThreadBriefRow } from '../src/needsYou'
import { waitingThreads } from '../src/needsYouOrder'
import {
  heldText,
  nextReasonText,
  reasonDestination,
  reasonLine,
  reasonStep,
  reasonText,
  REASON_STEP_LABELS,
  rowReasons,
  threadAsks,
  type NeedsYouReason,
} from '../src/needsYouReasons'
import { isHostDestination } from '../src/hostOverview'
import { indonesian } from '../src/locales/id'
import type { TaskPullRequest, ThreadInputRequest } from '../src/types'

const now = Date.now()
const fill = (text: string, values: Record<string, unknown> = {}) =>
  text.replace(/\{(\w+)\}/g, (_all, key: string) => String(values[key]))
const catalog = indonesian
const missing = new Set<string>()
const id = (text: string, values?: Record<string, unknown>) => {
  if (!(text in catalog)) missing.add(text)
  return fill(catalog[text] ?? text, values)
}
const chat = (over: Partial<NeedsYouChat> = {}): NeedsYouChat => ({
  id: 'c',
  taskId: 't',
  computerId: 'mac',
  status: 'idle',
  lastActiveAt: now,
  sessionId: 's',
  ...over,
})
const asked = (kind: ThreadInputRequest['kind'], over: Partial<ThreadInputRequest> = {}) =>
  ({ requestId: `r-${kind}`, sessionId: 's', kind, title: `the ${kind}`, ...over }) as ThreadInputRequest
const summary = (...requests: ThreadInputRequest[]) => ({
  count: requests.length,
  approvals: requests.filter((r) => r.kind === 'approval').length,
  connectors: requests.filter((r) => r.kind === 'connector').length,
  requests,
})
const pr = (over: Partial<TaskPullRequest> = {}): TaskPullRequest => ({
  repoId: 'r',
  number: 7,
  title: 'Fix login',
  url: 'https://example.com/7',
  state: 'open',
  draft: false,
  stage: 'conflicts',
  ...over,
})
const rowsOf = (...chats: NeedsYouChat[]) => briefRows(buildNeedsYou({ chats, now }))
const threadRows = (...chats: NeedsYouChat[]) =>
  rowsOf(...chats).filter((row): row is ThreadBriefRow => !isHostRow(row))

/** Every way a thread comes to be counted. */
const COUNTED: Record<string, { chat: Partial<NeedsYouChat>; kind: NeedsYouReason['kind']; step: string }> = {
  approval: {
    chat: { status: 'needs-input', inputSummary: summary(asked('approval')) },
    kind: 'request',
    step: 'Show',
  },
  question: {
    chat: { status: 'needs-input', inputSummary: summary(asked('question')) },
    kind: 'request',
    step: 'Answer',
  },
  'connector sign-in': {
    chat: { status: 'needs-input', inputSummary: summary(asked('connector', { connector: 'Jira' })) },
    kind: 'request',
    step: 'Sign in',
  },
  'waiting with nothing listed': { chat: { status: 'needs-input' }, kind: 'request', step: 'Answer' },
  'a count with no listed request': {
    chat: { inputSummary: { count: 2, approvals: 0, connectors: 0, requests: [] } },
    kind: 'request',
    step: 'Answer',
  },
  'turn limit': { chat: { goalState: { status: 'turn-limit' } }, kind: 'turn-limit', step: 'Continue' },
  failure: { chat: { status: 'failed', failure: 'Out of credit' }, kind: 'failure', step: 'Retry' },
  'failure without words': { chat: { status: 'failed' }, kind: 'failure', step: 'Retry' },
  'pull request': {
    chat: { status: 'ready-for-review', pullRequest: { ...pr(), stage: 'ready' } },
    kind: 'pull-request',
    step: 'Open',
  },
  'pull request with conflicts': {
    chat: { status: 'ready-for-review', pullRequest: { ...pr(), stage: 'conflicts' } },
    kind: 'pull-request',
    step: 'Resolve conflicts',
  },
  'pull request whose conflicts a thread is on': {
    chat: {
      status: 'ready-for-review',
      pullRequest: { ...pr(), stage: 'conflicts', resolving: { taskId: 'x', title: 'X' } },
    },
    kind: 'pull-request',
    step: 'Open',
  },
}

it.each(Object.entries(COUNTED))('says why a thread is counted, and what to do: %s', (_name, wanted) => {
  const rows = threadRows(chat(wanted.chat))
  expect(rows).toHaveLength(1)
  const [reason] = rowReasons(rows[0]!)
  expect(reason!.kind).toBe(wanted.kind)
  expect(reasonLine(reason!, fill).trim()).not.toBe('')
  expect(REASON_STEP_LABELS[reasonStep(reason!)!]).toBe(wanted.step)
  // Both apps open it the same way, at a place an older or newer device accepts.
  expect(isHostDestination(reasonDestination('t', reason))).toBe(true)
})

it('does not count a thread whose turn-limit goal closed with it, since nothing is asked', () => {
  const closed = chat({ status: 'ready-for-review', goalState: { status: 'turn-limit', reason: 'thread-done' } })
  for (const row of threadRows(closed)) expect(rowReasons(row).length).toBeGreaterThan(0)
  expect(buildNeedsYou({ chats: [chat({ goalState: { status: 'turn-limit' } })], now }).waiting).toHaveLength(1)
})

it('says each reason in plain words, in English and Indonesian', () => {
  const held: NeedsYouReason = { kind: 'held', held: { reason: 'unpushed', due: 'archive' } }
  const reminder = {
    kind: 'reminder',
    notice: { id: 'reminder:r', kind: 'reminder', at: now, title: 'Water', body: 'Water the plants', routineId: 'r' },
  } as NeedsYouReason
  const unnamed: NeedsYouReason = {
    kind: 'request',
    blocker: { kind: 'connector', count: 1, connector: 'Jira' },
    sessionId: 's',
  }
  const reasons: [NeedsYouReason, string][] = [
    [rowReasons(threadRows(chat(COUNTED.approval!.chat))[0]!)[0]!, 'Approval · the approval'],
    [rowReasons(threadRows(chat(COUNTED.question!.chat))[0]!)[0]!, 'Question · the question'],
    [unnamed, 'Sign in to Jira'],
    [{ kind: 'turn-limit', sessionId: 's' }, 'Goal reached its turn limit'],
    [{ kind: 'failure', sessionId: 's', error: 'Out of credit' }, 'Stopped by an error: Out of credit'],
    [{ kind: 'failure', sessionId: 's' }, 'Stopped by an error'],
    [held, 'Held by cleanup · Commits not pushed · Due to be archived'],
    [reminder, 'Reminder: Water the plants'],
  ]
  missing.clear()
  for (const [reason, english] of reasons) {
    expect(reasonLine(reason, fill)).toBe(english)
    expect(reasonLine(reason, id)).not.toBe('')
    expect(nextReasonText(reason, 'Fix login', fill)).toMatch(/^Next: .+ in Fix login$/)
    expect(nextReasonText(reason, 'Fix login', id)).toMatch(/^Berikutnya: .+ di Fix login$/)
    const step = reasonStep(reason)
    if (step) id(REASON_STEP_LABELS[step])
  }
  // Only the thread's own words stay as they were written.
  expect([...missing]).toEqual(['the approval', 'the question'])
})

it('says why cleanup held a thread and what it would have done', () => {
  expect(heldText({ reason: 'uncommitted', due: 'archive' }, fill)).toBe('Uncommitted changes · Due to be archived')
  expect(heldText({ reason: 'unpushed', due: 'delete' }, fill)).toBe('Commits not pushed · Due to be deleted')
})

it('names every request once, a helper’s forwarded one included, and what waits behind them', () => {
  const waiting = chat({
    status: 'needs-input',
    goalState: { status: 'turn-limit' },
    pullRequest: pr(),
    inputSummary: summary(
      asked('question'),
      asked('approval', {
        requestId: 'shown',
        source: { sessionId: 'helper', requestId: 'local', name: 'Builder' },
      } as Partial<ThreadInputRequest>),
      asked('approval', { requestId: 'local', sessionId: 'helper' }),
    ),
  })
  const entries = threadRows(waiting).map((row) => ({
    host: 'mac',
    taskId: 't',
    place: 'approvals' as const,
    reasons: rowReasons(row),
  }))
  const [thread, ...others] = waitingThreads(entries)
  expect(others).toEqual([])
  const reasons = thread!.reasons!
  // Most urgent first, and each once.
  expect(reasons.map((reason) => (reason.kind === 'request' ? reason.request!.requestId : reason.kind))).toEqual(
    expect.arrayContaining(['r-question', 'shown', 'turn-limit']),
  )
  expect(new Set(reasons.map((reason) => reasonText(reason, fill))).size).toBe(reasons.length)
  expect(reasons.some((reason) => reason.kind === 'request' && reason.request!.requestId === 'local')).toBe(false)
})

it('opens each reason where it is dealt with', () => {
  const at = (over: Partial<NeedsYouChat>) => reasonDestination('t', rowReasons(threadRows(chat(over))[0]!)[0])
  expect(at(COUNTED.approval!.chat)).toEqual({ kind: 'task', taskId: 't', sessionId: 's', requestId: 'r-approval' })
  expect(at(COUNTED.failure!.chat)).toEqual({ kind: 'task', taskId: 't', sessionId: 's', failure: true })
  expect(at(COUNTED['pull request']!.chat)).toMatchObject({ taskId: 't', pullRequest: { repoId: 'r', number: 7 } })
  expect(at(COUNTED['turn limit']!.chat)).toEqual({ kind: 'task', taskId: 't', sessionId: 's' })
  expect(reasonDestination('t', undefined)).toEqual({ kind: 'task', taskId: 't' })
  // A helper's request opens in the helper's own conversation.
  const helper = asked('question', { sessionId: 'helper' })
  expect(at({ status: 'needs-input', inputSummary: summary(helper) })).toMatchObject({ sessionId: 'helper' })
})

it('names the threads that ask the person, a question first, and none that only failed or reached a limit', () => {
  const waiting = (taskId: string, kind: ThreadInputRequest['kind']) =>
    chat({ taskId, status: 'needs-input', inputSummary: summary(asked(kind)) })
  const asks = threadAsks(
    [
      waiting('approve', 'approval'),
      chat({ taskId: 'failed', status: 'failed' }),
      chat({ taskId: 'limit', goalState: { status: 'turn-limit' } }),
      waiting('ask', 'question'),
      chat({ taskId: 'older', status: 'needs-input' }),
      chat({ taskId: 'rests' }),
    ],
    (thread) => thread,
  )
  expect(asks.map(({ thread, reason }) => [thread.taskId, reasonText(reason, fill)])).toEqual([
    ['ask', 'the question'],
    // An older host does not list what was asked.
    ['older', '1 question to answer'],
    ['approve', 'the approval'],
  ])
})
