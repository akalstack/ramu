// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement as el, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { translate } from '@ramu/shared/i18n'
import type { QuestionRequest, QuestionState } from '@ramu/shared/chat/questions'

const seen = vi.hoisted(() => ({
  tasks: [] as unknown[],
  stream: {} as Record<string, unknown>,
  invoke: vi.fn(async (..._args: unknown[]): Promise<unknown> => null),
  openTask: vi.fn(),
  openView: vi.fn(),
}))
vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn() }))
vi.mock('../src/i18n', () => ({
  useLanguage: () => 'en',
  formatLocale: () => 'en',
  formatCount: (value: number) => String(value),
  t: (text: string, values?: Record<string, string | number | { ordinal: number }>) => translate('en', text, values),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('@/components/app-toaster', () => ({ notify: { add: vi.fn() } }))
vi.mock('../src/chat/MarkdownText', () => ({ MarkdownText: () => null }))
vi.mock('../src/chat/QuestionMarkdown', () => ({
  QuestionMarkdown: ({ children, id }: { children: string; id?: string }) => el('p', { id }, children),
}))
vi.mock('../src/settings/accountNames', () => ({ useAccountLabel: () => () => 'Personal' }))
vi.mock('../src/settings/Usage', () => ({ windowLabel: () => '5-hour' }))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ catalogs: [] }),
  modelDisplayName: (id: string) => id,
}))
vi.mock('../src/git/reviews', () => ({ useReviews: () => ({ reviews: [] }), openReview: vi.fn() }))
vi.mock('../src/git/useGitChangeCount', () => ({ useGitChanges: () => ({ count: 0, added: 0, removed: 0 }) }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'h', invoke: seen.invoke }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    ui: { activeTaskId: 'project' },
    tasks: seen.tasks,
    projects: [],
    bindings: { t: [] },
    refreshBindings: async () => {},
    task: (id: string) => (seen.tasks as { id: string }[]).find((task) => task.id === id),
    openTask: seen.openTask,
    openView: seen.openView,
  }),
}))
vi.mock('../src/views/agent/hooks/useAgentStream', () => ({ useAgentStream: () => seen.stream }))

const { ThreadRow } = await import('../src/views/agent/components/StartedThreads')
const { QuestionDock } = await import('../src/chat/QuestionCard')

/** Each test asks its own, since what is filled in is kept by question. */
let id = 0
let request: QuestionRequest
const ask = () => {
  const requestId = `q${++id}`
  request = {
    kind: 'question',
    requestId,
    dependsOn: 'Paying the bill',
    questions: [
      {
        question: 'Which account?',
        options: [
          { label: 'Savings', description: '' },
          { label: 'Current', description: '' },
        ],
      },
    ],
  } as unknown as QuestionRequest
  seen.tasks = [
    {
      id: 't',
      title: 'Pay the bill',
      status: 'needs-input',
      inputSummary: {
        count: 1,
        approvals: 0,
        connectors: 0,
        requests: [{ sessionId: 's', requestId, kind: 'question', title: 'Which account?' }],
      },
    },
  ]
  seen.stream = {
    events: [request],
    hydrating: false,
    catchingUp: false,
    loadError: null,
    error: null,
    setError: vi.fn(),
    retry: vi.fn(),
  }
}

/** The thread's own form above its message box, open at first as in a thread. */
function Thread({ shown }: { shown: boolean }) {
  const [open, setOpen] = useState(true)
  return el(
    'aside',
    { 'data-thread': '' },
    el(QuestionDock, {
      sessionId: 's',
      taskId: 't',
      requests: [request],
      states: new Map<string, QuestionState>(),
      open,
      onOpenChange: setOpen,
      focus: null,
      shown,
    }),
  )
}
/** A project with the thread's card, and the thread beside it: closed, kept but out of sight, or open. */
const page = (thread?: 'hidden' | 'open') =>
  el(
    'main',
    {},
    el('div', { 'data-card-side': '' }, el(ThreadRow, { thread: { taskId: 't', title: 'Pay the bill' } as never })),
    thread && el(Thread, { shown: thread === 'open' }),
  )
const card = () => document.querySelector<HTMLElement>('[data-card-side]')!
const cardForm = () => card().querySelector<HTMLElement>('.question-card')
const besideOpen = () =>
  document.querySelector('[data-thread] .composer-tray-trigger')?.getAttribute('aria-expanded') === 'true'
const besideForm = () => document.querySelector<HTMLElement>('[data-thread] .question-card')!
const press = (words: string) => fireEvent.click(within(card()).getByRole('button', { name: words }))
const box = (form: HTMLElement) => form.querySelector('textarea')!

beforeEach(() => {
  Element.prototype.animate ??= (() => Object.assign(new EventTarget(), { cancel() {} })) as never
  vi.clearAllMocks()
  ask()
})
afterEach(cleanup)

it('leaves the workspace as it was whatever is pressed inside the question, and opens the thread from its title', () => {
  render(page())
  press('Answer')
  const row = card().querySelector<HTMLElement>('[data-transcript-card]')!
  const title = row.querySelector<HTMLElement>('[data-row-block]')!
  // The fill and the press are the title's own, so nothing of the form is inside them.
  expect(title.contains(cardForm())).toBe(false)
  expect(title.className).toContain('hover:bg-hover')
  for (let above = cardForm()!.parentElement!; above !== card(); above = above.parentElement!)
    expect(above.className).not.toContain('hover:bg-hover')
  const inside = [cardForm()!.parentElement!.parentElement!, cardForm()!, ...cardForm()!.querySelectorAll('*')]
  expect(inside.length).toBeGreaterThan(15)
  for (const part of inside) if (part.isConnected) fireEvent.click(part)
  expect(seen.openTask).not.toHaveBeenCalled()
  expect(seen.openView).not.toHaveBeenCalled()
  press('Hide question')
  expect(seen.openTask).not.toHaveBeenCalled()

  fireEvent.click(title.querySelector('[data-row-meta]')!)
  title.querySelector<HTMLElement>('[data-row-trigger]')!.click()
  expect(seen.openTask.mock.calls).toEqual([['t'], ['t']])
})

it('folds the card when its thread opens, and what was filled in goes along', () => {
  const view = render(page())
  press('Answer')
  fireEvent.change(box(cardForm()!), { target: { value: 'The joint one' } })
  // The title leads to the question itself, also where the thread is open already.
  card().querySelector<HTMLElement>('[data-row-trigger]')!.click()
  expect(seen.openView).toHaveBeenCalledWith('t', {
    kind: 'agent',
    sessionId: 's',
    focusRequestId: request.requestId,
  })
  view.rerender(page('open'))
  expect(cardForm()).toBeNull()
  expect(within(card()).getByRole('button', { name: 'Answer' })).toBeTruthy()
  expect(besideOpen()).toBe(true)
  expect(box(besideForm()).value).toBe('The joint one')
})

it('folds the card also when the thread was kept out of sight', () => {
  const view = render(page('hidden'))
  press('Answer')
  expect(cardForm()).not.toBeNull()
  view.rerender(page('open'))
  expect(cardForm()).toBeNull()
  expect(besideOpen()).toBe(true)
})

it('has one open form while the thread is beside, whichever was opened last, with the same answer in it', () => {
  render(page('open'))
  expect([!!cardForm(), besideOpen()]).toEqual([false, true])
  fireEvent.click(within(besideForm()).getByRole('radio', { name: /Current/ }))
  press('Answer')
  expect([!!cardForm(), besideOpen()]).toEqual([true, false])
  expect(within(cardForm()!).getByRole<HTMLInputElement>('radio', { name: /Current/ }).checked).toBe(true)
  fireEvent.click(document.querySelector('[data-thread] .composer-tray-trigger')!)
  expect([!!cardForm(), besideOpen()]).toEqual([false, true])
  // Closing the card's own gives the thread's back as it was.
  press('Answer')
  press('Hide question')
  expect([!!cardForm(), besideOpen()]).toEqual([false, true])
})

it('keeps the panel and the keyboard where they were once the answer is sent, and saves what was typed', async () => {
  vi.useFakeTimers()
  try {
    const view = render(page())
    press('Answer')
    fireEvent.change(box(cardForm()!), { target: { value: 'Savings' } })
    // Saved although the form closed right after.
    press('Hide question')
    await act(async () => vi.advanceTimersByTime(300))
    expect(seen.invoke).toHaveBeenCalledWith('agent.questionDraft', 's', request.requestId, {
      'Which account?': 'Savings',
    })
    press('Answer')
    const send = within(cardForm()!).getByRole('button', { name: 'Send answer' })
    send.focus()
    await act(async () => send.click())
    expect(seen.invoke).toHaveBeenCalledWith('agent.replyQuestion', 's', request.requestId, {
      'Which account?': 'Savings',
    })
    seen.tasks = [{ id: 't', title: 'Pay the bill', status: 'running' }]
    view.rerender(page())
    expect(cardForm()).toBeNull()
    expect(document.activeElement).toBe(card().querySelector('[data-row-trigger]'))
    expect(seen.openTask).not.toHaveBeenCalled()
    expect(seen.openView).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

it('says Open thread, never Answer, for what the card cannot take', () => {
  const task = seen.tasks[0] as { inputSummary: { approvals: number; requests: { kind: string }[] } }
  task.inputSummary.approvals = 1
  task.inputSummary.requests[0]!.kind = 'approval'
  render(page())
  expect(screen.queryByRole('button', { name: 'Answer' })).toBeNull()
  press('Open thread')
  expect(seen.openTask).toHaveBeenCalledWith('t')
})
