// @vitest-environment jsdom
import { closeQuestionAt, questionOpenedAt } from '@ramu/shared/chat/questionForms'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { translate } from '@ramu/shared/i18n'
import type { AgentEvent, StartedThread } from '@ramu/shared/types'
import type { ThreadQuestionEvent } from '@ramu/shared/chat/threadQuestions'
import { ThreadRow } from '../src/views/agent/components/StartedThreads'

const seen = vi.hoisted(() => ({
  tasks: [] as unknown[],
  stream: {} as Record<string, unknown>,
  invoke: vi.fn(async (..._args: unknown[]): Promise<unknown> => null),
  openTask: vi.fn(),
  openView: vi.fn(),
  external: vi.fn(async () => {}),
  place: vi.fn(async () => {}),
}))
vi.mock('../src/ipc', () => ({ ramu: {}, invoke: seen.external }))
vi.mock('../src/i18n', () => ({
  useLanguage: () => 'en',
  formatLocale: () => 'en',
  formatCount: (value: number) => String(value),
  t: (text: string, values?: Record<string, string | number | { ordinal: number }>) => translate('en', text, values),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('@/components/app-toaster', () => ({ notify: { add: vi.fn() } }))
vi.mock('../src/chat/MarkdownText', () => ({ MarkdownText: () => null }))
vi.mock('../src/chat/QuestionMarkdown', () => ({ QuestionMarkdown: ({ children }: { children: string }) => children }))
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
vi.mock('../src/chat/openActionPlace', () => ({ openActionPlace: seen.place }))
vi.mock('../src/chat/QuestionCard', () => ({
  QuestionDock: ({ focus, requests }: { focus: { requestId: string }; requests: { requestId: string }[] }) =>
    createElement('form', { 'data-form': requests[0]!.requestId, 'data-focus': focus.requestId }),
}))
vi.mock('../src/views/agent/hooks/useAgentStream', () => ({ useAgentStream: () => seen.stream }))

const thread: StartedThread = { taskId: 't', title: 'Pay the bill', projectName: 'ramu' }
const asks = (request: object) => ({
  id: 't',
  title: 'Pay the bill',
  status: 'needs-input',
  inputSummary: {
    count: 1,
    approvals: 0,
    connectors: 0,
    requests: [{ sessionId: 's', requestId: 'q', kind: 'question', title: 'Which account?', ...request }],
  },
})
const signIn = {
  title: 'Sign in to the bank',
  choices: { key: '0', options: ['Done', "I can't"] },
  open: { kind: 'browser', label: 'Open sign-in', tabId: 'tab' },
}
const question = { kind: 'question', requestId: 'q', questions: [{ question: 'Which account?' }] } as AgentEvent
const stream = (rest: object = {}) => ({
  events: [question],
  hydrating: false,
  catchingUp: false,
  loadError: null,
  error: null,
  setError: vi.fn(),
  retry: vi.fn(),
  ...rest,
})

let root: Root, box: HTMLElement
const draw = (props: { question?: ThreadQuestionEvent } = {}) =>
  act(() => root.render(createElement(ThreadRow, { thread, here: 'project', ...props })))
const button = (words: string) => [...box.querySelectorAll('button')].find((each) => each.textContent === words)
const press = (words: string) => act(async () => button(words)!.click())

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.animate ??= (() => Object.assign(new EventTarget(), { cancel() {} })) as never
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
  seen.stream = stream()
  vi.clearAllMocks()
})
afterEach(() => {
  act(() => root.unmount())
  // Every test asks the same question, and a card remembers that it was opened.
  closeQuestionAt('q', questionOpenedAt('q') ?? '')
  box.remove()
})

it('opens the form in the card with the keyboard in it, though the question was never passed on', async () => {
  seen.tasks = [asks({})]
  draw()
  expect(box.textContent).toContain('Which account?')
  await press('Answer')
  expect(box.querySelector('[data-form="q"]')?.getAttribute('data-focus')).toBe('q')
  // The form says the question, so the card's own line of it is gone until the form is hidden again.
  expect(box.querySelector('[data-row-line]')).toBeNull()
  await press('Hide question')
  expect(box.querySelector('[data-form]')).toBeNull()
  expect(box.querySelector('[data-row-line]')?.textContent).toBe('Which account?')
  expect(seen.openTask).not.toHaveBeenCalled()
})

it('says at once that it reads the question, then why it could not, with Retry', async () => {
  seen.tasks = [asks({})]
  seen.stream = stream({ events: [], hydrating: true })
  draw()
  await press('Answer')
  expect(box.querySelector('[data-row-question]')?.childElementCount).toBeGreaterThan(0)
  const failed = stream({ events: [], loadError: 'The host did not answer.' })
  seen.stream = failed
  draw()
  expect(box.textContent).toContain('Couldn’t load the question.')
  await press('Retry')
  expect(failed.retry).toHaveBeenCalled()
})

it('opens the thread at a request only it can answer, also when it is already open beside this one', async () => {
  seen.tasks = [asks({})]
  seen.stream = stream({ events: [] })
  draw()
  await press('Answer')
  await press('Answer in the thread')
  expect(seen.openView).toHaveBeenCalledWith('t', { kind: 'agent', sessionId: 's', focusRequestId: 'q' })
})

it('offers a sign-in its own steps, with no Answer first', async () => {
  seen.tasks = [asks(signIn)]
  draw()
  expect(box.textContent).toContain('Sign in to the bank')
  expect(button('Answer')).toBeUndefined()
  await press('Open sign-in')
  expect(seen.place).toHaveBeenCalledWith(signIn.open, expect.objectContaining({ taskId: 't' }))
  await press('Done')
  expect(seen.invoke).toHaveBeenCalledWith('agent.replyQuestion', 's', 'q', { 0: 'Done' })
  // Pressed once; the thread's own word changes the card.
  expect(button("I can't")!.disabled).toBe(true)
  await press('Sending…')
  expect(seen.invoke).toHaveBeenCalledTimes(1)
})

it('puts the place first, then Done once it was opened, and says why an answer failed beside them', async () => {
  seen.tasks = [asks({ ...signIn, requestId: 'failing' })]
  draw()
  const row = () => box.querySelector('[data-action-answers]')!
  const looks = () => [...row().querySelectorAll('button')].map((each) => each.className.includes('bg-primary'))
  expect([...row().querySelectorAll('button')].map((each) => each.textContent)).toEqual([
    'Open sign-in',
    'Done',
    "I can't",
  ])
  expect(looks()).toEqual([true, false, false])
  await press('Open sign-in')
  expect(looks()).toEqual([false, true, false])
  seen.invoke.mockRejectedValueOnce(new Error('The host did not answer.'))
  await press('Done')
  expect(row().querySelector('[role="alert"]')?.textContent).toContain('The host did not answer.')
  await press('Done')
  expect(seen.invoke).toHaveBeenCalledTimes(2)
  expect(row().querySelector('[role="alert"]')).toBeNull()
})

it('changes at once when it is answered on another device', () => {
  seen.tasks = [asks({ ...signIn, requestId: 'elsewhere' })]
  const passedOn = { taskId: 't', title: 'Pay the bill', sessionId: 's', open: true, request: question } as never
  draw({ question: passedOn })
  expect(button('Done')).toBeDefined()
  seen.tasks = [{ id: 't', title: 'Pay the bill', status: 'running', inputSummary: null }]
  draw({ question: passedOn })
  expect(button('Done')).toBeUndefined()
  expect(box.textContent).toContain('Working')
})

const pr = (number: number, rest: object = {}) => ({
  repoId: 'r',
  number,
  title: 'Change',
  url: `https://git.test/${number}`,
  state: 'open',
  draft: false,
  stage: 'checks-failing',
  checks: 'failure',
  ...rest,
})

it('names no pull request while it works, and one phrase with one step once it has settled', async () => {
  const four = { ...pr(1), otherCount: 1, others: [pr(2, { state: 'merged', stage: 'merged', checks: undefined })] }
  seen.tasks = [{ id: 't', title: 'Pay the bill', status: 'running', pullRequest: four }]
  draw()
  expect(box.textContent).not.toMatch(/#1|pull request/i)
  expect(box.textContent).not.toMatch(/·\s*·/)
  seen.tasks = [{ id: 't', title: 'Pay the bill', status: 'idle', executionState: 'idle', pullRequest: four }]
  draw()
  expect(box.textContent).toContain('2 pull requests · 1 needs a fix')
  expect(box.textContent).not.toContain('#1')
  seen.invoke.mockResolvedValueOnce('s')
  await press('Fix checks')
  expect(seen.invoke).toHaveBeenCalledWith('forge.fixChecks', 't', 'r', expect.stringContaining('/1'))
  await press('2 pull requests · 1 needs a fix')
  expect(box.textContent).toContain('#1')
  expect(box.textContent).toContain('#2')
})
