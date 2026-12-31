// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { NeedsYouReason } from '@ramu/shared/needsYouReasons'
import type { TaskPullRequest } from '@ramu/shared/types'

const calls = vi.hoisted(() => ({
  select: vi.fn(),
  invokeOn: vi.fn(async (..._args: unknown[]): Promise<unknown> => null),
  retryFailed: vi.fn(async () => {}),
  continueGoal: vi.fn(async () => {}),
  openReview: vi.fn(),
  finishReminder: vi.fn(async () => {}),
}))
vi.mock('../src/ipc', async (original) => ({ ...(await original<object>()), invokeOn: calls.invokeOn }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: calls.select }) }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({}) }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/lib/spring', async (original) => ({ ...(await original<object>()), springFrom: vi.fn() }))
vi.mock('../src/needs-you/reasonSteps', () => ({
  retryFailed: calls.retryFailed,
  continueGoal: calls.continueGoal,
  openReview: calls.openReview,
}))
vi.mock('../src/needs-you/reminderActions', () => ({
  finishReminder: calls.finishReminder,
  snoozeReminder: vi.fn(),
  snoozeChoices: () => [{ choice: 'hour', label: 'In an hour' }],
}))

const { NeedsYouLine } = await import('../src/needs-you/NeedsYouLine')
const { cardShows, unsaidReasons } = await import('../src/needs-you/useLineReasons')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const pullRequest = {
  repoId: 'r',
  number: 7,
  title: 'Fix',
  url: 'u',
  state: 'open',
  draft: false,
  stage: 'conflicts',
} as TaskPullRequest
const request = (
  kind: 'approval' | 'question' | 'connector',
  requestId: string = kind,
  sessionId = 's',
): NeedsYouReason => ({
  kind: 'request',
  blocker: { kind, count: 1 },
  request: { requestId, sessionId, kind, title: `the ${kind}` } as never,
  sessionId,
})
const failure: NeedsYouReason = { kind: 'failure', sessionId: 's', error: 'Out of credit' }
const reminder = {
  kind: 'reminder',
  notice: { id: 'reminder:r', kind: 'reminder', at: 1, title: 'Water', body: 'Water the plants', routineId: 'r' },
} as NeedsYouReason

let host: HTMLElement, root: Root
const onContinue = vi.fn()
const show = ([reason]: NeedsYouReason[], readOnly = false) =>
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(NeedsYouLine, { hostId: 'studio', taskId: 't', reason: reason!, readOnly, onContinue }),
      ),
    ),
  )
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)
const press = (name: string) => act(async () => button(name)!.click())

beforeEach(() => {
  vi.clearAllMocks()
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('leads to a request on its own host and never answers it from the line', async () => {
  for (const [kind, step] of [
    ['approval', 'Show'],
    ['question', 'Answer'],
    ['connector', 'Sign in'],
  ] as const) {
    show([request(kind)])
    expect(host.textContent).toContain(`the ${kind}`)
    await press(step)
    expect(calls.select).toHaveBeenLastCalledWith('studio', {
      kind: 'task',
      taskId: 't',
      sessionId: 's',
      requestId: kind,
    })
  }
  expect(calls.invokeOn).not.toHaveBeenCalled()
})

it('takes the one step of every other reason', async () => {
  show([{ kind: 'turn-limit', sessionId: 's' }])
  expect(host.textContent).toContain('Goal reached its turn limit')
  await press('Continue')
  expect(calls.continueGoal).toHaveBeenCalledWith('studio', 's')
  expect(onContinue).toHaveBeenCalledOnce()

  show([failure])
  expect(host.textContent).toContain('Stopped by an error: Out of credit')
  await press('Retry')
  expect(calls.retryFailed).toHaveBeenCalledWith('studio', 't')

  show([{ kind: 'pull-request', sessionId: 's', pullRequest: { ...pullRequest, prepared: true } as never }])
  await press('Review and send')
  expect(calls.openReview).toHaveBeenCalledOnce()

  show([{ kind: 'held', held: { reason: 'unpushed', due: 'archive' } }])
  await press('Push')
  expect(calls.invokeOn).toHaveBeenLastCalledWith('studio', 'threads.pushHeld', 't')
  show([{ kind: 'held', held: { reason: 'uncommitted', due: 'archive' } }])
  await press('Keep')
  expect(calls.invokeOn).toHaveBeenLastCalledWith('studio', 'threads.keep', 't')

  show([reminder])
  expect(host.textContent).toContain('Reminder: Water the plants')
  expect(button('Snooze')).toBeTruthy()
  await press('Done')
  expect(calls.finishReminder).toHaveBeenCalledOnce()
})

it('informs a viewer without buttons that act, and keeps long words to one line', () => {
  const long = 'x'.repeat(400)
  show([{ kind: 'failure', sessionId: 's', error: long }], true)
  // The words open the whole error; nothing closes a failure that still stands.
  const words = host.querySelector<HTMLButtonElement>('button')!
  expect(host.querySelectorAll('button')).toHaveLength(1)
  expect(words.title).toContain(long)
  expect(words.querySelector('.truncate')?.textContent).toContain(long)
  show([reminder], true)
  expect(host.querySelectorAll('button')).toHaveLength(0)
})

it('does not repeat a card on screen, and says it once the card is out of view', () => {
  const view = {
    sessionId: 's',
    cards: [{ requestId: 'approval', place: 'approval' as const }],
    hidden: new Set<string>(),
    settled: () => false,
    loading: false,
  }
  const approval = request('approval')
  expect(unsaidReasons([approval, failure], view)).toEqual([failure])
  expect(unsaidReasons([approval], { ...view, hidden: new Set(['approval']) })).toEqual([approval])
  // An error whose card goes on in a new thread is said there alone.
  const gone = { ...failure, error: 'The folder this thread works in is gone: /work/shop.' }
  expect(unsaidReasons([gone], view)).toEqual([])
  // Not drawn at all, or asked in a helper's conversation: only the line says it.
  expect(unsaidReasons([approval], { ...view, cards: [] })).toEqual([approval])
  const helper = request('question', 'q', 'helper')
  expect(unsaidReasons([helper], view)).toEqual([helper])
  // Answered here before the list heard, or still being read: nothing flashes.
  expect(unsaidReasons([approval], { ...view, cards: [], settled: () => true })).toEqual([])
  expect(unsaidReasons([approval], { ...view, cards: [], loading: true })).toEqual([])
})

it('counts a card as shown only when what fits of it is in view', () => {
  const room = { top: 0, bottom: 500 }
  expect(cardShows({ top: 100, bottom: 300 }, room)).toBe(true)
  expect(cardShows({ top: 400, bottom: 600 }, room)).toBe(false)
  expect(cardShows({ top: 600, bottom: 700 }, room)).toBe(false)
  // Taller than the window: as much as fits is all there is to show.
  expect(cardShows({ top: -100, bottom: 900 }, room)).toBe(true)
})
