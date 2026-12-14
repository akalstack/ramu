import { createElement, isValidElement, type ReactNode, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type Task } from '@ramu/shared/types'
import { GitFork } from '../src/icons'
import { TaskRow } from '../src/sidebar/projects/TaskRow'

const state = vi.hoisted(() => ({
  computers: null as null | { computers: { id: string; name: string }[] },
  ownInvoke: vi.fn(),
  hostInvoke: vi.fn(),
  hostRefresh: vi.fn(),
  hostChange: vi.fn((_id: string, _patch: unknown, call: () => Promise<unknown>) => call()),
  forget: vi.fn(),
  open: vi.fn(),
  select: vi.fn(),
  host: { id: 'remote', status: 'connected' as string },
  store: null as Record<string, unknown> | null,
  menu: [] as { key?: string; disabled?: boolean }[],
  waiting: null as { count: number; attention: boolean } | null,
}))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: (initial: unknown) => [initial, vi.fn()],
  useRef: (initial: unknown) => ({ current: initial }),
  useEffect() {},
}))
vi.mock('../src/sidebar/projects/ThreadSelectionBar', () => ({ useBulkActionsContext: () => null }))
vi.mock('../src/sidebar/projects/threadSelection', () => ({
  threadSelection: { toggle: vi.fn(), range: vi.fn(), clear: vi.fn() },
  useThreadSelection: () => new Set<string>(),
}))
// The rows' other phrases are matched as written; a preview's prefixes and a wait's names are filled, so a row's line
// reads as shown.
const FILLED = vi.hoisted(
  () => new Set(['You: {0}', '{0}: {1}', 'Waiting on {0}', '{0} threads working', '{0} needs you', '{0} failed']),
)
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string>) =>
    values && FILLED.has(text) ? text.replace(/\{(\d)\}/g, (_, key: string) => values[key] ?? '') : text,
}))
vi.mock('../src/ipc', () => ({ invoke: state.ownInvoke, copyText: vi.fn() }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => state.computers }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ ...state.host, isLocal: state.host.id === 'local', invoke: state.hostInvoke }),
}))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({ activeHost: 'local', select: state.select }),
}))
vi.mock('../src/workspace/workspace', () => ({
  useRowStore: () => state.store,
  useRowSelect: (select: (store: unknown) => unknown) => select(state.store),
  useRowStoreReader: () => () => state.store,
}))
vi.mock('../src/composer/outbox', () => ({ useWaitingMessages: () => state.waiting }))
vi.mock('../src/models/ModelSets', () => ({ useModelSets: () => ({ initialSettings: DEFAULT_AGENT_SETTINGS }) }))
vi.mock('../src/Menu', () => ({
  useContextMenu: (_name: string, items: typeof state.menu) => {
    state.menu = items
    return {}
  },
  Dialog: () => null,
}))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/sidebar/projects/TaskStateIcon', () => ({
  TaskEnd: ({ children }: { children: ReactNode | ((time: ReactNode) => ReactNode) }) => {
    const time = createElement('span', { key: 'time', className: 'task-time' }, 'time')
    return typeof children === 'function' ? children(time) : [children, time]
  },
}))
vi.mock('@/components/desktop-button', () => ({ Button: 'button' }))
vi.mock('../src/sidebar/projects/AgentStack', () => ({ AgentStack: () => createElement('span', {}, 'agent-icon') }))
vi.mock('../src/FadeText', () => ({
  FadeText: ({ text, className }: { text: string; className?: string }) => createElement('span', { className }, text),
}))

const task: Task = {
  id: 'same-id',
  title: 'Remote thread',
  projectId: 'p',
  mode: 'current',
  workspaceId: null,
  status: 'idle',
  createdAt: 1,
  lastActiveAt: 1,
  pinnedAt: null,
}
// The other host's store: it happens to have a thread with the same id as the one open on screen.
const remoteStore = () => ({
  tasks: [task],
  workspaces: [],
  bindings: {},
  ui: { activeTaskId: 'same-id', openTaskIds: ['same-id'] },
  composing: null,
  refresh: state.hostRefresh,
  changeThread: state.hostChange,
  forgetTask: state.forget,
  openTask: state.open,
  unread: new Set(['same-id']),
})
const elements = (node: ReactNode): ReactElement<Record<string, unknown>>[] => {
  if (!isValidElement<Record<string, unknown>>(node)) return []
  return [node, ...[node.props.children].flat(Infinity).flatMap((child) => elements(child as ReactNode))]
}
beforeEach(() => {
  state.computers = null
  vi.clearAllMocks()
  state.host = { id: 'remote', status: 'connected' }
  state.store = remoteStore()
  state.waiting = null
  state.hostInvoke.mockImplementation(async (method: string) =>
    method === 'tasks.doneImpact'
      ? { commands: 0, helpers: 0, computer: false, browserTabs: 0, servers: 0, turn: false }
      : task,
  )
  state.hostRefresh.mockResolvedValue(undefined)
})

it('opens another host’s row through the selection and never highlights a colliding task ID', () => {
  const tree = TaskRow({ task })
  const row = elements(tree).find((node) => node.props.role === 'button')!
  expect(row.props.className).not.toContain(' active')
  ;(row.props.onClick as () => void)()
  expect(state.select).toHaveBeenCalledWith('remote', { kind: 'task', taskId: 'same-id' })
  expect(state.open).not.toHaveBeenCalled()
})

it('opens a row of the host on screen in its store directly', () => {
  state.host = { id: 'local', status: 'connected' }
  const row = elements(TaskRow({ task })).find((node) => node.props.role === 'button')!
  expect(row.props.className).toContain(' active')
  ;(row.props.onClick as () => void)()
  expect(state.open).toHaveBeenCalledWith('same-id')
  expect(state.select).not.toHaveBeenCalled()
})

it('runs pin and done with the row host’s own invoke and shows them in that host’s store first', async () => {
  const buttons = elements(TaskRow({ task }))
  const pin = buttons.find((node) => node.props['aria-label'] === 'Pin thread')!
  ;(pin.props.onClick as (e: { stopPropagation(): void }) => void)({ stopPropagation() {} })
  await vi.waitFor(() => expect(state.hostInvoke).toHaveBeenCalledWith('tasks.pin', 'same-id', true))
  expect(state.hostChange).toHaveBeenCalledWith(
    'same-id',
    { pinnedAt: expect.any(Number) },
    expect.any(Function),
    'same-id:pin',
  )
  const done = buttons.find((node) => node.props['aria-label'] === 'Mark thread done')!
  ;(done.props.onClick as (e: { stopPropagation(): void }) => void)({ stopPropagation() {} })
  await vi.waitFor(() => expect(state.hostInvoke).toHaveBeenCalledWith('tasks.done', 'same-id', true, false))
  expect(state.hostChange).toHaveBeenLastCalledWith(
    'same-id',
    { doneAt: expect.any(Number) },
    expect.any(Function),
    'same-id:done',
  )
  // The list follows the action's own result; no full reload of the host.
  expect(state.hostRefresh).not.toHaveBeenCalled()
  expect(state.ownInvoke).not.toHaveBeenCalled()
  expect(state.forget).not.toHaveBeenCalled()
})

it('keeps offline rows visible and makes their actions unavailable', () => {
  state.host = { id: 'remote', status: 'offline' }
  const tree = TaskRow({ task })
  const row = elements(tree).find((node) => node.props.role === 'button')!
  ;(row.props.onClick as () => void)()
  expect(state.select).not.toHaveBeenCalled()
  expect(row.props['aria-disabled']).toBe(true)
  expect(elements(tree).find((node) => node.props['aria-label'] === 'Pin thread')!.props.disabled).toBe(true)
  expect(renderToStaticMarkup(tree)).toContain('Remote thread')
})

it('offers a shared-workspace rename only for a known workspace on its connected host', () => {
  const isolated = { ...task, mode: 'worktree' as const, workspaceId: 'w' }
  state.store = { ...remoteStore(), workspaces: [{ id: 'w', projectId: 'p', name: 'Shared checkout' }] }
  TaskRow({ task: isolated })
  expect(state.menu.find((entry) => entry.key === 'rename-workspace')?.disabled).toBe(false)
  state.host.status = 'offline'
  TaskRow({ task: isolated })
  expect(state.menu.find((entry) => entry.key === 'rename-workspace')?.disabled).toBe(true)
  state.host = { id: 'local', status: 'offline' }
  TaskRow({ task: isolated })
  expect(state.menu.find((entry) => entry.key === 'rename-workspace')?.disabled).toBe(true)
  state.store = remoteStore()
  TaskRow({ task: isolated })
  expect(state.menu.find((entry) => entry.key === 'rename-workspace')).toBeUndefined()
})

it('shows last known rows of a host whose store has not loaded, without actions', () => {
  state.store = null
  const tree = TaskRow({ task })
  const row = elements(tree).find((node) => node.props.role === 'button')!
  ;(row.props.onClick as () => void)()
  expect(state.select).not.toHaveBeenCalled()
  expect(row.props['aria-disabled']).toBe(true)
  expect(renderToStaticMarkup(tree)).toContain('Remote thread')
})

it('adds a context line only when there is a project or branch to name', () => {
  const lines = (tree: ReactNode) =>
    elements(tree).filter((node) => String(node.props.className).startsWith('task-context'))
  // A thread with nothing to name stays one line, as short as before.
  const plain = TaskRow({ task })
  expect(lines(plain)).toHaveLength(0)
  expect(elements(plain).find((node) => node.props.role === 'button')!.props.className).toContain('min-h-[30px]')
  const branched = { ...task, branch: 'feat/fix-login' }
  const tree = TaskRow({ task: branched, projectName: 'Shop' })
  expect(lines(tree)).toHaveLength(1)
  expect(elements(tree).find((node) => node.props.role === 'button')!.props.className).toContain('min-h-11')
  expect(renderToStaticMarkup(tree)).toMatch(/Remote thread.*Shop.*feat\/fix-login/)
  // Under its project's own header the branch shows too.
  expect(renderToStaticMarkup(TaskRow({ task: branched }))).toContain('feat/fix-login')
  // The branch Ramu named after the thread repeats its title, so it stays out of the row.
  const derived = renderToStaticMarkup(
    TaskRow({ task: { ...task, mode: 'worktree', branch: 'ramu/fix-login' }, wide: true }),
  )
  expect(derived).not.toContain('ramu/fix-login')
  // Nor does a mark stand in for it: the worktree mark is for a branch not known yet.
  expect(derived).not.toContain('Isolated worktree')
  expect(renderToStaticMarkup(TaskRow({ task: { ...task, mode: 'worktree', branch: undefined } }))).toContain(
    'Isolated worktree',
  )
})

it('names its host first, only when there is more than one', () => {
  const branched = { ...task, branch: 'main' }
  const mine = { id: state.host.id, name: 'mac-mini' }
  state.computers = { computers: [mine] }
  expect(renderToStaticMarkup(TaskRow({ task: branched }))).not.toContain('mac-mini')
  state.computers = { computers: [mine, { id: 'another', name: 'MacBook' }] }
  expect(renderToStaticMarkup(TaskRow({ task: branched, projectName: 'Shop' }))).toMatch(/mac-mini · Shop.*>main</)
  expect(renderToStaticMarkup(TaskRow({ task }))).toContain('mac-mini')
})

it('names the branch an open thread’s bindings report when the host list has none', () => {
  state.store = {
    ...remoteStore(),
    bindings: { 'same-id': [{ folderOnly: false, taskBranch: null, checkedOut: 'main' }] },
  }
  expect(renderToStaticMarkup(TaskRow({ task }))).toContain('>main<')
})

it('keeps every icon in one group at the right edge: under the time on two-line rows, after it on one-line rows', () => {
  const finished = {
    ...task,
    doneAt: 5,
    branch: 'main',
    startedFrom: { groupId: 'g', taskId: 'parent', title: 'Parent' },
  }
  const tree = TaskRow({ task: finished, projectName: 'Shop' })
  const context = elements(tree).find((node) => String(node.props.className).startsWith('task-context'))!
  const head = elements(tree).find((node) => String(node.props.className).startsWith('task-head'))!
  expect(renderToStaticMarkup(context)).toContain('agent-icon')
  expect(renderToStaticMarkup(head)).not.toContain('agent-icon')
  expect(elements(context).some((node) => node.type === GitFork)).toBe(true)
  // A one-line row ends with one icon group (marks, then agents) after the time, on the same right edge as the
  // context line of a two-line row.
  const plain = TaskRow({ task: { ...task, startedFrom: finished.startedFrom } })
  const line = renderToStaticMarkup(
    elements(plain).find((node) => String(node.props.className).startsWith('task-head'))!,
  )
  expect(line).toMatch(/time<\/span><span class="task-trailing[^"]*">.*<span>agent-icon<\/span><\/span><\/span>$/)
  expect(line.indexOf('time</span>')).toBeLessThan(line.indexOf('task-trailing'))
})

it('counts the messages waiting for its host, and marks them when one needs attention', () => {
  const mark = () => renderToStaticMarkup(TaskRow({ task }))
  expect(mark()).not.toContain('waiting to send')
  state.waiting = { count: 2, attention: false }
  expect(mark()).toContain('{0} messages waiting to send')
  expect(mark()).not.toContain('text-need')
  state.waiting = { count: 1, attention: true }
  expect(mark()).toContain('1 message waiting to send')
  expect(mark()).toContain('text-need')
})

it('reads a row’s second line as project or chat app · host, then its branch, on the same line', () => {
  const mine = { id: state.host.id, name: 'mac-mini' }
  state.computers = { computers: [mine, { id: 'another', name: 'MacBook' }] }
  const branched = { ...task, branch: 'feat/x' }
  expect(renderToStaticMarkup(TaskRow({ task: branched, projectName: 'ramu', wide: true }))).toMatch(
    /task-detail.*ramu · mac-mini.*task-branch[^>]*title="feat\/x".*aria-label="feat\/x".*>feat\/x</,
  )
  // A long branch is cut in the middle: its start truncates, its end keeps its width.
  const long = renderToStaticMarkup(
    TaskRow({ task: { ...task, branch: 'feat/payments-reconciliation-worker-v2' }, projectName: 'ramu', wide: true }),
  )
  expect(long).toMatch(
    /class="min-w-0 truncate"[^>]*>feat\/payments-reconciliati<\/span><span class="flex-none"[^>]*>on-worker-v2</,
  )
  // A chat app conversation's thread has no project: the chat app takes the project's place.
  const conversation = { ...branched, projectId: NO_PROJECT, channel: { id: 'c1', name: 'Telegram' } }
  const html = renderToStaticMarkup(TaskRow({ task: conversation, projectName: 'No project', wide: true }))
  expect(html).toMatch(/Telegram · mac-mini.*task-branch/)
  expect(html).not.toContain('No project')
})

it('names what a waiting thread waits on in place of its branch, one clipped part beside the place', () => {
  const html = renderToStaticMarkup(
    TaskRow({
      task: {
        ...task,
        executionState: undefined,
        branch: 'ramu/split-sidebar-into-chats-and-threads-sec',
        waitsOn: { threadId: 'other', title: 'Remove three-dot menu from Chats sidebar header' },
      } as Task,
      projectName: 'ramu',
      wide: true,
    }),
  )
  expect(html).toMatch(/task-detail[^"]*overflow-hidden.*ramu.*task-state-word[^>]*>Waiting on &quot;\{0\}&quot;</)
  expect(html).not.toContain('task-branch')
})

it('gives the slot after the place to the status of every wait on work, with the branch out of it', () => {
  const branch = 'ramu/remove-t3-code-look-rule-from-ui-md'
  const cases: [string, Partial<Task>, RegExp][] = [
    [
      'waiting on a thread',
      { executionState: undefined, waitsOn: { threadId: 'x', title: 'A long title' } },
      /Waiting on &quot;\{0\}&quot;/,
    ],
    ['in line to deliver', { delivery: { state: 'queued', position: 2 } }, /In line to deliver · \{2\}/],
    ['delivering', { delivery: { state: 'landing', position: 1, step: 'ci' } }, /Delivering</],
    ['waiting for room', { hold: { kind: 'room', host: 'mac', position: 2 } } as Partial<Task>, /Waiting</],
    [
      'checks running',
      { helperSummary: { active: 1, commands: 1, commandNames: ['pnpm test'] } } as Partial<Task>,
      /Checks running · \{0\}/,
    ],
    ['at a usage limit', { waitingUntil: Date.now() + 60_000 }, /Limit reached/],
  ]
  for (const [name, extra, word] of cases) {
    const html = renderToStaticMarkup(
      TaskRow({ task: { ...task, branch, ...extra } as Task, projectName: 'ramu', wide: true }),
    )
    expect(html, name).toMatch(new RegExp(`task-detail[^"]*overflow-hidden.*task-state-word[^>]*>[^<]*${word.source}`))
    expect(html, name).not.toContain('task-branch')
  }
  // A short state word keeps a branch the person chose beside it, each part clipping in its own box.
  const working = renderToStaticMarkup(
    TaskRow({ task: { ...task, branch: 'feat/payments-v2', status: 'running' }, projectName: 'ramu', wide: true }),
  )
  expect(working).toMatch(/task-branch[^"]*overflow-hidden.*task-state-word[^>]*>Working</)
  // Working while it delivers reads as one word, the delivery, with its step in the tooltip.
  const both = renderToStaticMarkup(
    TaskRow({
      task: { ...task, branch, status: 'running', delivery: { state: 'landing', position: 1, step: 'ci' } } as Task,
      projectName: 'ramu',
      wide: true,
    }),
  )
  expect(both.match(/task-state-word/g)).toHaveLength(1)
  expect(both).toMatch(/title="Delivering · waiting for CI"[^>]*>Delivering</)
  expect(both).not.toContain('>Working<')
  // A pull request keeps its stage beside the status, clipped in its own box.
  const pr = renderToStaticMarkup(
    TaskRow({
      task: {
        ...task,
        branch,
        delivery: { state: 'queued', position: 2 },
        pullRequest: { number: 119, stage: 'review', url: 'https://example.com/pr/119' },
      } as unknown as Task,
      projectName: 'ramu',
      wide: true,
    }),
  )
  // The status word is the delivery, so the pull request gives its number alone.
  expect(pr).toMatch(/task-fact[^"]*overflow-hidden.*#119.*task-state-word[^>]*>In line to deliver/)
  // With no other status, its stage is the row's status word, and the fact keeps its number.
  const review = renderToStaticMarkup(
    TaskRow({
      task: {
        ...task,
        executionState: 'idle',
        pullRequest: { number: 119, stage: 'review-required', url: 'https://example.com/pr/119' },
      } as unknown as Task,
      projectName: 'ramu',
      wide: true,
    }),
  )
  expect(review).toMatch(/#119<\/span><\/span>.*task-state-word[^>]*>Waiting on review</)

  // A thread reviewing someone else's pull request shows its review stage instead of Waiting on review.
  for (const [reviewStage, expected] of [
    ['reviewing', 'Reviewing'],
    ['review-sent', 'Review sent'],
    ['approved', 'Approved'],
    ['changes-requested', 'Changes requested'],
    ['updated-since-review', 'Updated since your review'],
  ] as const) {
    const html = renderToStaticMarkup(
      TaskRow({
        task: {
          ...task,
          executionState: 'idle',
          pullRequest: {
            number: 119,
            stage: 'review-required',
            role: 'reviewer',
            reviewStage,
            url: 'https://example.com/pr/119',
          },
        } as unknown as Task,
        projectName: 'ramu',
        wide: true,
      }),
    )
    expect(html).toContain(`>${expected}<`)
    expect(html).not.toContain('Waiting on review')
  }
})

it('reads finished work that has not landed as Ready to deliver, not as a done check', () => {
  const ready = {
    ...task,
    branch: 'ramu/remove-t3-code-look-rule-from-ui-md',
    executionState: 'idle',
    lifecycle: { state: 'running', outcome: 'finished', undelivered: { commits: 1 } },
  } as Task
  const html = renderToStaticMarkup(TaskRow({ task: ready, projectName: 'ramu', wide: true }))
  expect(html).toMatch(/task-state-word[^"]*text-foreground[^>]*>Ready to deliver</)
})

it('keeps every wide row two lines tall: no third line, whatever the thread carries', () => {
  const busy = {
    ...task,
    branch: 'feat/a-very-long-branch-name-that-goes-on',
    pullRequest: { number: 231, stage: 'review', url: 'u', repoId: 'r' },
    status: 'needs-input',
  } as unknown as Task
  const row = elements(TaskRow({ task: busy, projectName: 'ramu', wide: true })).find(
    (node) => node.props.role === 'button',
  )!
  expect(row.props.className).toMatch(/(^| )h-12( |$)/)
  expect(row.props.className).not.toContain('h-auto')
  const html = renderToStaticMarkup(TaskRow({ task: busy, projectName: 'ramu', wide: true }))
  expect(html).not.toContain('task-reason')
  // A pull request is the fact, its icon with it rather than among the marks, and the branch is left out.
  expect(html).toMatch(/task-detail.*ramu.*task-fact[^>]*aria-label="Pull request #\{0\}: \{1\}".*#231/)
  expect(html).not.toContain('task-branch')
  expect(html.match(/Pull request #/g)).toHaveLength(1)
})

it('leaves the project chip out of a no-project thread, keeping its fact alone', () => {
  const loose = { ...task, projectId: NO_PROJECT, branch: 'main' }
  const html = renderToStaticMarkup(TaskRow({ task: loose, projectName: 'No project', wide: true }))
  expect(html).not.toContain('task-place')
  expect(html).not.toContain('No project')
  expect(html).toMatch(/task-detail.*task-branch/)
  const bare = renderToStaticMarkup(TaskRow({ task: { ...task, projectId: NO_PROJECT }, wide: true }))
  expect(bare).toMatch(/task-detail/)
  expect(bare).not.toMatch(/task-place|task-fact|task-branch/)
})

it('ends a wide row’s first line with its time, then the actions that replace it, so the title truncates before them', () => {
  const html = renderToStaticMarkup(
    TaskRow({ task: { ...task, title: 'A long title' }, projectName: 'ramu', wide: true }),
  )
  // In the line's flow rather than laid over its end: title, time, then the hover actions, all before the second line.
  expect(html).toMatch(/A long title.*task-time.*row-actions[^"]*task-actions.*Pin thread.*Mark thread done.*ramu/)
  expect(html).not.toMatch(/task-actions[^"]*absolute/)
  // Hover and keyboard focus swap the time for the actions alike; the time leaves the line instead of holding its space.
  const row = elements(TaskRow({ task, wide: true })).find((node) => node.props.role === 'button')!
  for (const state of ['hover', 'focus-within']) {
    expect(row.props.className).toContain(`[&:${state}_.task-trailing]:hidden`)
    expect(row.props.className).toContain(`[&:${state}_.task-actions]:flex`)
  }
  expect(row.props.className).not.toMatch(/task-trailing\]:invisible/)
})

it('ends a wide row’s second line with its state word in its colour, after its project and fact', () => {
  const wide = (extra: Partial<Task>, projectName?: string) =>
    renderToStaticMarkup(TaskRow({ task: { ...task, branch: 'main', ...extra } as Task, projectName, wide: true }))
  for (const [status, word, tone] of [
    ['needs-input', 'Needs input', 'text-need'],
    ['failed', 'Failed', 'text-bad'],
    ['running', 'Working', 'text-(--run)'],
  ] as const) {
    const html = wide({ status }, 'ramu')
    // The first line holds only the title and its end; the word comes after the project and branch on the second.
    expect(html).toMatch(
      new RegExp(`task-detail.*ramu.*task-branch.*task-state-word[^"]*${tone.replace(/[()]/g, '\\$&')}[^>]*>${word}<`),
    )
    expect(html.split('task-detail')[0]).not.toContain(word)
  }
  // A running thread on a named step still says Working, as on the phone; the step is in the word's tooltip.
  const stepping = wide(
    { status: 'running', step: { label: 'Running tests', detail: 'vitest' } } as Partial<Task>,
    'ramu',
  )
  expect(stepping).toMatch(/task-state-word[^>]*title="Working · Running tests · vitest"[^>]*>Working</)
  // A thread with no project shows its word alone on the second line.
  const loose = wide({ status: 'failed', projectId: NO_PROJECT, branch: null })
  expect(loose).toMatch(/task-detail.*task-state-word[^>]*>Failed</)
  expect(loose).not.toMatch(/task-place|task-branch/)
  // A finished thread's check and an idle thread's quiet time say it all: no word.
  expect(wide({ status: 'idle' }, 'ramu')).not.toContain('task-state-word')
  state.store = { ...remoteStore(), unread: new Set() }
  expect(wide({ status: 'idle' }, 'ramu')).not.toContain('task-state-word')
  // The word stays on hover and focus; only the time gives way to the actions.
  const row = elements(TaskRow({ task, wide: true })).find((node) => node.props.role === 'button')!
  expect(row.props.className).not.toContain('task-state-word]:hidden')
})

it('marks an unread wide row with a dot, and leaves a read one without it', () => {
  const unread = renderToStaticMarkup(TaskRow({ task, projectName: 'ramu', wide: true }))
  expect(unread).toMatch(/task-unread[^>]*aria-label="Unread"/)
  state.store = { ...remoteStore(), unread: new Set() }
  const read = renderToStaticMarkup(TaskRow({ task, projectName: 'ramu', wide: true }))
  expect(read).not.toContain('task-unread')
})

/** A part of a row's second line as an element's class, apart from the selectors that name it. */
const part = (names: string) => new RegExp(`[" ]task-(${names})[" ]`)

it('reads a conversation under Chats in two lines: its host, then where it stands, with no message preview', () => {
  const telegram = { ...task, projectId: NO_PROJECT, channel: { id: 'c1', name: 'Telegram' } }
  const inApp: Task = { ...task, projectId: NO_PROJECT, channel: { id: 'ramu-chat', name: 'Chat', inApp: true } }
  state.computers = { computers: [{ id: state.host.id, name: 'mac-mini' }] }
  const draw = (own: Task, inChats = true) => renderToStaticMarkup(TaskRow({ task: own, wide: true, inChats }))
  const rowClass = (own: Task) =>
    String(
      elements(TaskRow({ task: own, wide: true, inChats: true })).find((node) => node.props.role === 'button')!.props
        .className,
    )
  for (const conversation of [telegram, inApp]) {
    // Two lines always, with one host too: a chat has no project, so its host is its place.
    const bare = draw(conversation)
    expect(rowClass(conversation)).toContain('h-12')
    expect(rowClass(conversation)).not.toContain('h-8')
    expect(bare).toMatch(/[" ]task-place[" ].*<svg.*>mac-mini</)
    expect(bare).not.toMatch(/task-detail[^"]*:hidden/)
    expect(bare).not.toMatch(/>Telegram<|>Chat</)
  }
  // The latest message is read in the chat, never on its row.
  const replied = draw({ ...inApp, lastMessagePreview: { by: 'agent', text: 'The build is green.' } })
  expect(replied).not.toContain('The build is green.')
  expect(replied).not.toMatch(part('preview'))
  // Waiting on the person or at work, the state ends the line in its colour.
  const asking = draw({ ...inApp, status: 'needs-input' })
  expect(asking).toMatch(/task-place.*mac-mini.*task-state-word[^"]*text-need[^>]*>Needs input</)
  const working = draw({ ...inApp, status: 'running' })
  expect(working).toMatch(/task-place.*mac-mini.*task-state-word[^"]*text-\(--run\)[^>]*>Working</)
  // Listed among threads, the same conversation names its app.
  expect(draw(telegram, false)).toMatch(/[" ]task-place[" ].*>Telegram</)
})

it('titles a row bright while it is not done and dim once it ended, whatever is unread', () => {
  const titleClass = (own: Task) =>
    /class="(task-title [^"]*)"/.exec(renderToStaticMarkup(TaskRow({ task: own, wide: true })))![1]
  for (const extra of [
    { status: 'running' },
    { status: 'needs-input' },
    { status: 'failed' },
    { hold: { kind: 'room', host: 'mac', position: 2 } },
  ] as Partial<Task>[])
    expect(titleClass({ ...task, ...extra } as Task)).toMatch(/ text-foreground( |$)/)
  // The store marks this thread unread: finished, it still reads dim, with its dot.
  expect(titleClass({ ...task, executionState: 'idle' } as Task)).toContain('text-(--text-2)')
  expect(titleClass({ ...task, executionState: 'stopped' } as Task)).toContain('text-(--text-2)')
})

it('names the threads a row waits on, as plain words of work under way, and stops once they ended', () => {
  const waiting: Task = {
    ...task,
    executionState: 'idle',
    followUps: [{ id: 'f', note: 'Check them', threadIds: ['a', 'b'], reported: [], createdAt: 1 }],
    lastMessagePreview: { by: 'agent', text: 'Started two threads.' },
  }
  const draw = (own: Task, inChats = true) => renderToStaticMarkup(TaskRow({ task: own, wide: true, inChats }))
  const one = draw({ ...waiting, waitingOn: [{ threadId: 'a', title: 'Plugins index', state: 'working' }] })
  expect(one).toMatch(/task-waits[^"]*text-\(--run\)[^>]*>.*Waiting on Plugins index</)
  // The whole row opens the thread, so the words are no button or hover target of their own.
  expect(one).toMatch(/<span class="task-state-word[^"]*task-waits[^>]*>Waiting on Plugins index<\/span>/)
  expect(one).not.toMatch(/<button[^>]*task-waits/)
  expect(one).not.toContain('Show the threads it waits on')
  expect(one).not.toContain('Started two threads.')
  expect(one).not.toContain('Waiting on another thread')
  const many = draw({
    ...waiting,
    waitingOn: [
      { threadId: 'a', title: 'Plugins index', state: 'working' },
      { threadId: 'b', title: 'Docs', state: 'waiting' },
    ],
  })
  expect(many).toMatch(/task-waits[^"]*text-\(--run\)[^>]*>.*2 threads working</)
  expect(many).not.toMatch(/<button[^>]*task-waits/)
  // Every waited thread ended without reporting yet: the row no longer says it waits.
  const over = draw({
    ...waiting,
    waitingOn: [
      { threadId: 'a', title: 'Plugins index', state: 'finished' },
      { threadId: 'b', title: 'Docs', state: 'stopped' },
    ],
  })
  expect(over).not.toMatch(/threads working|Waiting on/)
  // One needing the person or failing takes the row's words in its tone.
  const needs = draw({
    ...waiting,
    waitingOn: [
      { threadId: 'a', title: 'Docs', state: 'working' },
      { threadId: 'b', title: 'Plugins index', state: 'needs-you' },
    ],
  })
  expect(needs).toMatch(/task-waits[^"]*text-need[^>]*>.*Plugins index needs you</)
  const failed = draw({ ...waiting, waitingOn: [{ threadId: 'a', title: 'Tests', state: 'failed' }] })
  expect(failed).toMatch(/task-waits[^"]*text-bad[^>]*>.*Tests failed</)
  // Listed among threads, the words end the second line in place of the plain wait.
  expect(draw({ ...waiting, waitingOn: [{ threadId: 'a', title: 'Plugins index', state: 'working' }] }, false)).toMatch(
    /task-waits[^>]*>.*Waiting on Plugins index</,
  )
  // A host that sends no list keeps the plain words.
  expect(draw(waiting)).toContain('Waiting on another thread')
  expect(draw(waiting)).not.toContain('task-waits')
})
