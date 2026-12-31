// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement as el } from 'react'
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
const { useQuestionDockOpen } = await import('../src/chat/questionForms')
const { TranscriptShown } = await import('../src/views/agent/lib/transcriptShown')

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

type Focus = { requestId: string; at: number } | null
/** The thread's own form above its message box, open at first as in a thread. */
function Thread({
  shown,
  focus = null,
  requests = [request],
}: {
  shown: boolean
  focus?: Focus
  requests?: unknown[]
}) {
  const asked = requests as QuestionRequest[]
  const [open, setOpen] = useQuestionDockOpen(
    `h:s${id}`,
    asked.map((one) => one.requestId),
  )
  return el(
    'aside',
    { 'data-thread': '' },
    asked.length > 0 &&
      el(QuestionDock, {
        sessionId: 's',
        taskId: 't',
        requests: asked,
        states: new Map<string, QuestionState>(),
        open,
        onOpenChange: setOpen,
        focus,
        place: `thread:h:s${id}`,
        shown,
      }),
  )
}
interface Page {
  /** Whether the project's transcript, with the thread's card, is on screen. */
  project?: boolean
  focus?: Focus
  requests?: unknown[]
  /** Drawn anew instead of updated. */
  cardKey?: string
  threadKey?: string
}
/** A project with the thread's card, and the thread beside it: closed, kept but out of sight, or open. */
const page = (
  thread?: 'hidden' | 'open',
  { project = true, focus, requests, cardKey = 'c', threadKey = 't' }: Page = {},
) =>
  el(
    'main',
    {},
    el(
      TranscriptShown.Provider,
      { value: project },
      el(
        'div',
        { 'data-card-side': '' },
        el(ThreadRow, { key: cardKey, here: `p${id}`, thread: { taskId: 't', title: 'Pay the bill' } as never }),
      ),
    ),
    thread && el(Thread, { key: threadKey, shown: thread === 'open', focus, requests }),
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
  view.rerender(page('open', { focus: { requestId: request.requestId, at: 1 } }))
  expect(cardForm()).toBeNull()
  expect(within(card()).getByRole('button', { name: 'Answer' })).toBeTruthy()
  expect(besideOpen()).toBe(true)
  expect(box(besideForm()).value).toBe('The joint one')
})

it('keeps the card open when its thread comes beside it, and shows the form in the thread while the card is away', () => {
  const view = render(page('hidden'))
  press('Answer')
  view.rerender(page('open'))
  expect([!!cardForm(), besideOpen()]).toEqual([true, false])
  view.rerender(page('open', { project: false }))
  expect(besideOpen()).toBe(true)
  view.rerender(page('hidden'))
  expect(cardForm()).not.toBeNull()
})

const trigger = () => document.querySelector<HTMLElement>('[data-thread] .composer-tray-trigger')!
const another = () => ({ ...request, requestId: `${request.requestId}-more` })

it('keeps the question open above the message box, with the keyboard and the draft, whatever is drawn while the agent works', () => {
  const view = render(page('open'))
  const field = box(besideForm())
  act(() => field.focus())
  fireEvent.change(field, { target: { value: 'The jo' } })
  const same = () => {
    expect([!!cardForm(), besideOpen()]).toEqual([false, true])
    expect(document.activeElement).toBe(field)
    expect(field.isConnected && field.value).toBe('The jo')
  }
  seen.stream = { ...seen.stream, events: [request, { kind: 'text', text: 'Working' }] }
  view.rerender(page('open'))
  same()
  view.rerender(page('open', { cardKey: 'again' }))
  same()
  view.rerender(page('open', { requests: [another(), request], cardKey: 'again' }))
  same()
  view.rerender(page('open', { requests: [request, another()], project: false, cardKey: 'again' }))
  same()
  view.rerender(page('open', { cardKey: 'third' }))
  same()
})

it('keeps the form on the card when the card or the thread is drawn again, without taking the keyboard back', () => {
  const view = render(page('open'))
  press('Answer')
  expect(document.activeElement).toBe(cardForm())
  fireEvent.change(box(cardForm()!), { target: { value: 'The jo' } })
  document.body.focus()
  ;(document.activeElement as HTMLElement).blur()
  for (const drawn of [{ threadKey: 'again' }, { threadKey: 'again', cardKey: 'again' }]) {
    view.rerender(page('open', drawn))
    expect([!!cardForm(), besideOpen()]).toEqual([true, false])
    expect(box(cardForm()!).value).toBe('The jo')
    expect(document.activeElement).toBe(document.body)
  }
  // Its events are read again, and the question is missing for a moment.
  const { events } = seen.stream
  seen.stream = { ...seen.stream, events: [], catchingUp: true }
  view.rerender(page('open', { threadKey: 'again', cardKey: 'again' }))
  expect(besideOpen()).toBe(false)
  seen.stream = { ...seen.stream, events, catchingUp: false }
  view.rerender(page('open', { threadKey: 'again', cardKey: 'again' }))
  expect([!!cardForm(), besideOpen()]).toEqual([true, false])
})

it('leaves a question the person closed closed, until another one comes', () => {
  const focus = { requestId: request.requestId, at: 1 }
  const view = render(page('open', { focus }))
  expect(besideOpen()).toBe(true)
  fireEvent.click(trigger())
  expect(besideOpen()).toBe(false)
  view.rerender(page('open', { focus, requests: [] }))
  view.rerender(page('open', { focus }))
  expect(besideOpen()).toBe(false)
  view.rerender(page('open', { focus, threadKey: 'again' }))
  expect(besideOpen()).toBe(false)
  view.rerender(page('open', { focus, threadKey: 'again', requests: [request, another()] }))
  expect(besideOpen()).toBe(true)
})

it('stays at the question the person turned to when it is drawn again or others come first', () => {
  const second = another()
  const third = { ...request, requestId: `${request.requestId}-third` }
  const view = render(page('open', { requests: [request, second] }))
  const shown = () => besideForm().dataset.questionRequest
  fireEvent.click(document.querySelector('[data-thread] [aria-label="Next question"]')!)
  expect(shown()).toBe(second.requestId)
  view.rerender(page('open', { requests: [third, request, second] }))
  expect(shown()).toBe(second.requestId)
  view.rerender(page('open', { requests: [] }))
  view.rerender(page('open', { requests: [request, second], threadKey: 'again' }))
  expect(shown()).toBe(second.requestId)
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
