import { createElement, isValidElement, type ReactNode, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type Task } from '@ramu/shared/types'
import { GitFork } from '../src/icons'
import { releasePointerFocus } from '../src/lib/pointerFocus'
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
  menu: [] as { key?: string; disabled?: boolean; onSelect?: () => void }[],
  contextMenu: () => {},
  waiting: null as { count: number; attention: boolean; since: number } | null,
  renaming: false,
  viewOnly: false,
}))
vi.mock('../src/sidebar/projects/ProjectHoverCard', () => ({ ProjectHoverCard: () => null }))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  // The row's one flag is whether its name is being edited.
  useState: (initial: unknown) => [initial === false ? state.renaming : initial, vi.fn()],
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
  currentLanguage: () => 'en',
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
// The rows are called as plain functions here; how a pick lights up is selection.test.ts's.
vi.mock('../src/lib/selection', () => ({
  pickThen: (_group: string, _key: string, open: () => void) => open(),
  useChosen: (_group: string, _key: string, active: boolean) => active,
}))
vi.mock('../src/components/project-icon', () => ({
  ProjectIcon: ({ project }: { project: { id: string } }) => createElement('i', { 'data-project-icon': project.id }),
}))
vi.mock('../src/navigation/channelKinds', () => ({ useChannelKind: () => undefined }))
vi.mock('../src/composer/outbox', () => ({ useWaitingMessages: () => state.waiting }))
vi.mock('../src/views/agent/lib/unsentSubmissions', () => ({ useUnsentMessages: () => null }))
vi.mock('../src/models/LoginPicker', () => ({ LoginPicker: () => null }))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ initialSettings: DEFAULT_AGENT_SETTINGS }),
  useInitialSettingsReader: () => () => DEFAULT_AGENT_SETTINGS,
}))
vi.mock('../src/Menu', () => ({
  useContextMenu: (_name: string, items: () => typeof state.menu) => {
    state.menu = items()
    return { onContextMenu: state.contextMenu }
  },
  Dialog: () => null,
}))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/sidebar/projects/TaskStateIcon', () => ({
  WaitWords: ({ status }: { status: { short: string } }) => status.short,
  useStateIconIsPullRequest: () => false,
  TaskEnd: ({ children }: { children: (end: ReactNode, parts: { mark: ReactNode; time: ReactNode }) => ReactNode }) => {
    const time = createElement('span', { key: 'time', className: 'task-time' }, 'time')
    return children(time, { mark: null, time })
  },
}))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ viewOnly: state.viewOnly, canWrite: () => !state.viewOnly }),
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
  projectOf: () => undefined,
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
  const inside = node.props.children
  // The end of a row's first line is drawn through a function (TaskEnd).
  const children = typeof inside === 'function' ? inside(null) : inside
  return [node, ...[children].flat(Infinity).flatMap((child) => elements(child as ReactNode))]
}
beforeEach(() => {
  state.computers = null
  vi.clearAllMocks()
  state.host = { id: 'remote', status: 'connected' }
  state.store = remoteStore()
  state.waiting = null
  state.renaming = false
  state.viewOnly = false
  state.hostInvoke.mockImplementation(async (method: string) =>
    method === 'tasks.doneImpact'
      ? { commands: 0, helpers: 0, computer: false, browserTabs: 0, servers: 0, turn: false }
      : method === 'routines.ofThreads'
        ? { routines: [], reminders: 0 }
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

it('runs done with the row host’s own invoke and shows it in that host’s store first', async () => {
  const buttons = elements(TaskRow({ task }))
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
  expect(elements(tree).find((node) => node.props['aria-label'] === 'Mark thread done')!.props.disabled).toBe(true)
  expect(renderToStaticMarkup(tree)).toContain('Remote thread')
})

it('says nothing of a host still connecting, and Offline once it is away', () => {
  const words = () =>
    elements(TaskRow({ task }))
      .flatMap((node) => [
        node.props.offline,
        node.props['aria-label'],
        node.props['aria-description'],
        node.props.title,
      ])
      .filter((value) => value === true || String(value).includes('Offline'))
  state.host = { id: 'remote', status: 'connecting' }
  expect(words()).toEqual([])
  state.host = { id: 'remote', status: 'offline' }
  expect(words()).not.toEqual([])
})

it('offers a shared-workspace rename only for a known workspace on its connected host', () => {
  const isolated = { ...task, mode: 'worktree' as const, workspaceId: 'w' }
  state.store = { ...remoteStore(), workspaces: [{ id: 'w', projectId: 'p', name: 'Shared checkout' }] }
  TaskRow({ task: isolated })
  expect(state.menu.find((entry) => entry.key === 'rename-workspace')).toMatchObject({ key: 'rename-workspace' })
  expect(state.menu.find((entry) => entry.key === 'rename-workspace')?.disabled).toBeUndefined()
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
  expect(line).toMatch(
    /<\/span><span class="task-trailing[^"]*">.*<span>agent-icon<\/span><\/span><\/span><span class="task-actions/,
  )
  expect(line.indexOf('task-time')).toBeLessThan(line.lastIndexOf('task-trailing'))
})

it('names no provider on a project’s or a thread’s row, whose card does when it matters', () => {
  const chat = { selected: false, open: vi.fn() }
  for (const props of [
    { inChats: true, summary: [{ group: 'working' as const, text: '{0} working', values: { 0: 1 } }] },
    { projectName: 'Shop' },
  ])
    expect(renderToStaticMarkup(TaskRow({ task, wide: true, chat, ...props }))).not.toContain('agent-icon')
})

it('keeps the summary’s row to one line: its title with all the room, and its actions', () => {
  const chat = { selected: false, open: vi.fn() }
  const row = (props: { projectName?: string }) =>
    renderToStaticMarkup(TaskRow({ task: { ...task, branch: 'feat/x' }, oneLine: true, chat, ...props }))
  expect(row({ projectName: 'Shop' })).toMatch(/Remote thread.*Shop.*aria-label="Thread actions"/)
  // The repository's name takes nothing from the title: its icon shows it, and a screen reader says it.
  expect(row({ projectName: 'Shop' })).toMatch(/class="task-place sr-only">Shop</)
  expect(row({})).not.toContain('task-place')
  // The branch, the agents and a second line are the tab's.
  expect(row({})).not.toMatch(/feat\/x|agent-icon|task-detail|task-context/)
})

it('leads every form of a thread’s row with its repository’s icon, drawn once and before the title', () => {
  const chat = { selected: false, open: vi.fn() }
  for (const form of [{ wide: true }, { oneLine: true }, {}]) {
    const html = renderToStaticMarkup(
      TaskRow({ task, chat, projectName: 'Shop', projectIcon: { id: 'p', name: 'Shop' }, ...form }),
    )
    expect(html.match(/data-project-icon/g)).toHaveLength(1)
    expect(html).toMatch(/row-mark.*data-project-icon.*Remote thread.*Shop/)
    // How it stands is at the row's end, after its title.
    expect(html).toMatch(/Remote thread.*task-time/)
  }
  const loose = renderToStaticMarkup(TaskRow({ task: { ...task, projectId: NO_PROJECT }, wide: true }))
  expect(loose).toMatch(/row-mark.*lucide-messages-square.*Remote thread/)
})

it('counts the messages waiting for its host, and marks them when one needs attention', () => {
  const mark = () => renderToStaticMarkup(TaskRow({ task }))
  expect(mark()).not.toContain('waiting to send')
  state.waiting = { count: 2, attention: false, since: 1 }
  expect(mark()).toContain('{0} messages waiting to send')
  expect(mark()).not.toContain('text-need')
  state.waiting = { count: 1, attention: true, since: 1 }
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

it('says in grey what a thread waits for, keeping its branch on the line', () => {
  const branch = 'feat/payments-v2'
  for (const [name, extra] of [
    ['waiting on a thread', { executionState: undefined, waitsOn: { threadId: 'x', title: 'A long title' } }],
    ['waiting for room', { hold: { kind: 'room', host: 'mac', position: 2, since: 1 } }],
  ] as [string, Partial<Task>][]) {
    const html = renderToStaticMarkup(
      TaskRow({ task: { ...task, branch, ...extra } as Task, projectName: 'ramu', wide: true }),
    )
    expect(html, name).toMatch(
      /task-detail.*ramu.*task-branch.*task-state-word[^"]*text-\(--text-2\)[^>]*>Waiting (on|for)/,
    )
  }
  // Checks and a usage limit still say what holds the thread, beside the branch.
  for (const [extra, word, tone] of [
    [
      { helperSummary: { active: 1, commands: 1, commandNames: ['pnpm test'] } },
      /Checks running · \{0\}/,
      'text-(--run)',
    ],
    [{ waitingUntil: Date.now() + 60_000 }, /Limit reached/, 'text-(--text-2)'],
  ] as [Partial<Task>, RegExp, string][]) {
    const html = renderToStaticMarkup(
      TaskRow({ task: { ...task, branch, ...extra } as Task, projectName: 'ramu', wide: true }),
    )
    expect(html).toMatch(
      new RegExp(`task-branch.*task-state-word[^"]*${tone.replace(/[()]/g, '\\$&')}[^>]*>[^<]*${word.source}`),
    )
  }
  const working = renderToStaticMarkup(
    TaskRow({ task: { ...task, branch, status: 'running' }, projectName: 'ramu', wide: true }),
  )
  expect(working).toMatch(/task-branch[^"]*overflow-hidden.*task-state-word[^>]*>Working</)
  // With no run state to tell, the pull request's stage is no status word: its icon and its words carry it.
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
  expect(review).toContain('title="Pull request #{0}: {1}"')
  expect(review).toContain('#119')
  expect(review).not.toContain('task-state-word')
})

it('says how a pull request’s checks stand with one mark after its number, and no words in the row', () => {
  const html = (checks: string | null, stage = 'review-required', prState = 'open') =>
    renderToStaticMarkup(
      TaskRow({
        task: { ...task, pullRequest: { number: 165, state: prState, stage, checks, url: 'u' } } as unknown as Task,
        projectName: 'a-long-repository-name-that-needs-its-room',
        wide: true,
      }),
    )
  const marks = (row: string) => [...row.matchAll(/data-pr-mark="([^"]+)"/g)].map(([, mark]) => mark)
  expect(marks(html('success'))).toEqual(['approved'])
  expect(marks(html('failure'))).toEqual(['failed'])
  expect(marks(html('pending'))).toEqual(['running'])
  // What matters more takes the one place, and a merged one is told by its shape.
  expect(marks(html('success', 'conflicts'))).toEqual(['conflict'])
  expect(marks(html('success', 'ready'))).toEqual(['ready'])
  expect(marks(html('success', 'merged', 'merged'))).toEqual([])
  expect(html('success')).toMatch(/#165<\/span><span class="ml-0.5[^"]*"><svg[^>]*text-\(--row-ok\)/)
  // The words are for the pointer and a screen reader; the project's name has the room.
  expect(html('success').replace(/<[^>]+>/g, ' ')).not.toMatch(/Checks|passed/)
  expect(html('success')).toMatch(/task-place[^>]*flex-\[0_1_auto\].*task-fact[^>]*flex-none/)
})

it('names no host for a thread on this computer, and the other host for one elsewhere', () => {
  state.computers = {
    computers: [
      { id: state.host.id, name: 'This host', local: true },
      { id: 'b', name: 'MacBook' },
    ],
  } as typeof state.computers
  const mine = renderToStaticMarkup(TaskRow({ task: { ...task, branch: 'main' }, projectName: 'ramu', wide: true }))
  expect(mine).not.toContain('This host')
  expect(mine).toMatch(/task-place.*ramu.*task-branch/)
  state.computers = {
    computers: [
      { id: 'b', name: 'This host', local: true },
      { id: state.host.id, name: 'MacBook' },
    ],
  } as typeof state.computers
  expect(renderToStaticMarkup(TaskRow({ task, projectName: 'ramu', wide: true }))).toContain('ramu · MacBook')
})

it('says on a chat’s row how its threads stand, each count in its colour, with nothing to press beside it', () => {
  const chat: Task = { ...task, projectId: NO_PROJECT, channel: { id: 'ramu-chat', name: 'Chat', inApp: true } }
  state.computers = { computers: [{ id: state.host.id, name: 'mac-mini' }] }
  const html = renderToStaticMarkup(
    TaskRow({
      task: chat,
      wide: true,
      inChats: true,
      summary: [
        { group: 'working', text: '{0} working', values: { 0: 4 } },
        { group: 'needs-you', text: '1 needs you', values: {} },
      ],
    }),
  )
  expect(html).toMatch(
    /task-place.*mac-mini.*task-summary.*text-\(--run\)[^>]*>\{0\} working<.*·.*text-need[^>]*>1 needs you</,
  )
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
  // Once: its tooltip and its accessible name are the one mark's.
  expect(html.match(/aria-label="Pull request #/g)).toHaveLength(1)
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

it('ends a wide row’s first line in one slot, where the actions take the place of the mark and time without moving it', () => {
  const draw = () =>
    renderToStaticMarkup(
      TaskRow({ task: { ...task, status: 'running', title: 'A long title' }, projectName: 'ramu', wide: true }),
    )
  const html = draw()
  expect(html).toMatch(/A long title.*task-end.*task-rest.*task-time.*task-actions.*Mark thread done.*ramu/)
  // Both stay laid out in one grid cell, so the slot is as wide at rest as on hover; hidden actions take no focus.
  expect(html).toMatch(/task-end grid[^"]*\*:\[grid-area:1\/1\]/)
  expect(html).toMatch(/task-row [^"]*swap-row.*task-rest [^"]*swap-rest.*task-actions swap-actions/)
  // A mouse click focuses what it hits; that alone must not keep the buttons out.
  expect(html).not.toContain('focus-within')
  // A device that may only read the host has no actions, so its mark and time stay.
  state.viewOnly = true
  expect(draw()).not.toContain('task-actions')
  expect(draw()).not.toContain('swap-rest')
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

it('marks an unread wide row with a heavier title only, with no dot', () => {
  const unread = renderToStaticMarkup(TaskRow({ task, projectName: 'ramu', wide: true }))
  expect(unread).not.toContain('task-unread')
  expect(unread).toMatch(/task-title[^"]*font-medium/)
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
    expect(bare).toMatch(/[" ]task-place[" ][^>]*><span[^>]*>mac-mini</)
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

it('titles a row bright while at work, softer once idle and dimmest once done, whatever is unread', () => {
  const titleClass = (own: Task) =>
    /class="(task-title [^"]*)"/.exec(renderToStaticMarkup(TaskRow({ task: own, wide: true })))![1]
  for (const extra of [
    { status: 'running' },
    { status: 'needs-input' },
    { status: 'failed' },
    { hold: { kind: 'room', host: 'mac', position: 2, since: 1 } },
  ] as Partial<Task>[])
    expect(titleClass({ ...task, ...extra } as Task)).toMatch(/ text-foreground( |$)/)
  // The store marks this thread unread: finished, it still reads softer than work under way.
  expect(titleClass({ ...task, executionState: 'idle' } as Task)).toContain('text-(--text-2)')
  expect(titleClass({ ...task, executionState: 'stopped' } as Task)).toContain('text-(--text-2)')
  const rowClass = (own: Task) =>
    /class="(task-row [^"]*)"/.exec(renderToStaticMarkup(TaskRow({ task: own, wide: true })))![1]
  expect(titleClass({ ...task, executionState: 'idle', doneAt: 5 } as Task)).toContain('text-(--text-3)')
  expect(rowClass({ ...task, executionState: 'idle', doneAt: 5 } as Task)).toMatch(/ done( |$)/)
  expect(rowClass({ ...task, executionState: 'idle' } as Task)).not.toMatch(/ done( |$)/)
})

it('names the threads a row waits on in grey while they work, and one that asks or failed in its colour', () => {
  const waiting: Task = {
    ...task,
    executionState: 'idle',
    waitsOn: { threadId: 'a' },
    lastMessagePreview: { by: 'agent', text: 'Started two threads.' },
  }
  const draw = (own: Task, inChats = true) => renderToStaticMarkup(TaskRow({ task: own, wide: true, inChats }))
  const one = draw({ ...waiting, waitingOn: [{ threadId: 'a', title: 'Plugins index', state: 'working' }] })
  expect(one).toMatch(/task-state-word[^"]*text-\(--text-2\)[^>]*>Waiting on Plugins index</)
  expect(one).not.toContain('Started two threads.')
  const many = draw({
    ...waiting,
    waitingOn: [
      { threadId: 'a', title: 'Plugins index', state: 'working' },
      { threadId: 'b', title: 'Docs', state: 'waiting' },
    ],
  })
  expect(many).toMatch(/task-state-word[^"]*text-\(--text-2\)[^>]*>2 threads working</)
  // One needing the person or failing takes the row's words in its tone; the whole row opens the thread.
  const needs = draw({
    ...waiting,
    waitingOn: [
      { threadId: 'a', title: 'Docs', state: 'working' },
      { threadId: 'b', title: 'Plugins index', state: 'needs-you' },
    ],
  })
  expect(needs).toMatch(/<span class="task-state-word[^"]*text-need[^>]*>Plugins index needs you<\/span>/)
  expect(needs).not.toMatch(/<button[^>]*task-state-word/)
  const failed = draw({ ...waiting, waitingOn: [{ threadId: 'a', title: 'Tests', state: 'failed' }] })
  expect(failed).toMatch(/task-state-word[^"]*text-bad[^>]*>.*Tests failed</)
})

it('pins from the row’s menu on the row host, shown in that host’s store first', async () => {
  TaskRow({ task })
  const pin = state.menu.find((entry) => entry.key === 'pin') as { onSelect?(): void } | undefined
  pin!.onSelect!()
  await vi.waitFor(() => expect(state.hostInvoke).toHaveBeenCalledWith('tasks.pin', 'same-id', true))
  expect(state.hostChange).toHaveBeenCalledWith(
    'same-id',
    { pinnedAt: expect.any(Number) },
    expect.any(Function),
    'same-id:pin',
  )
})

it('has no pin button, only a quiet mark on a pinned row', () => {
  const chat = { id: 'ramu-chat', name: 'Chat', inApp: true }
  for (const own of [task, { ...task, projectId: NO_PROJECT, channel: chat } as Task]) {
    const labels = (row: Task) =>
      [...renderToStaticMarkup(TaskRow({ task: row, wide: true })).matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map(
        (match) => match[1],
      )
    expect(labels(own)).toHaveLength(2)
    expect(labels({ ...own, pinnedAt: 1 })).toEqual(labels(own))
    expect(renderToStaticMarkup(TaskRow({ task: { ...own, pinnedAt: 1 }, wide: true }))).toContain(
      'aria-label="Pinned"',
    )
  }
})

it('gives a chat row a one-click Archive with its Undo, and never Mark done', async () => {
  state.host = { id: 'local', status: 'connected' }
  const chat = { ...task, projectId: NO_PROJECT, channel: { id: 'ramu-chat', name: 'Ramu', inApp: true } } as Task
  state.store = { ...remoteStore(), tasks: [chat] }
  const buttons = elements(TaskRow({ task: chat }))
  expect(buttons.some((node) => node.props['aria-label'] === 'Mark thread done')).toBe(false)
  const archive = buttons.find((node) => node.props['aria-label'] === 'Archive project')!
  ;(archive.props.onClick as (e: { stopPropagation(): void }) => void)({ stopPropagation() {} })
  await vi.waitFor(() => expect(state.hostInvoke).toHaveBeenCalledWith('tasks.archive', 'same-id', true))
  expect(state.hostChange).toHaveBeenLastCalledWith(
    'same-id',
    { status: 'archived' },
    expect.any(Function),
    'same-id:archive',
  )
  // A thread row keeps its Mark done and gets no Archive button.
  const threadButtons = elements(TaskRow({ task }))
  expect(threadButtons.some((node) => node.props['aria-label'] === 'Archive project')).toBe(false)
  expect(threadButtons.some((node) => node.props['aria-label'] === 'Mark thread done')).toBe(true)
})

it('draws a thread marked done as done, whatever it was waiting for when marked', () => {
  const done = { ...task, doneAt: 5, executionState: undefined } as Task
  const draw = (own: Task) => renderToStaticMarkup(TaskRow({ task: own, wide: true }))
  for (const extra of [
    { waitsOn: { threadId: 'other', title: 'Other' } },
    { hold: { kind: 'room', host: 'mac', position: 2, since: 1 } },
  ] as Partial<Task>[]) {
    const html = draw({ ...done, ...extra })
    expect(html).toMatch(/class="task-title [^"]*text-\(--text-3\)/)
    expect(html).not.toContain('Waiting')
  }
})

it.each([
  ['a two-line row', { wide: true }],
  ['a plain row', {}],
])('edits the name of %s in its own line: same height, no buttons, time or provider', (_name, kind) => {
  const shown = { task: { ...task, branch: 'main' }, projectName: 'ramu', ...kind }
  const height = () =>
    String(elements(TaskRow(shown)).find((node) => node.props.role === 'button')!.props.className).match(
      /(?<!\S)(?:min-)?h-\S+/g,
    )
  const before = height()
  const detail = renderToStaticMarkup(TaskRow(shown)).match(/task-detail.*?ramu/)?.[0]
  state.renaming = true
  expect(before).not.toBeNull()
  expect(height()).toEqual(before)
  const html = renderToStaticMarkup(TaskRow(shown))
  // The field is exactly the title line's 20px, whatever the page's field rules say.
  expect(html).toMatch(/inline-edit[^"]*h-5![^"]*min-h-5!/)
  expect(html).not.toMatch(/task-actions|Mark thread done|task-time|agent-icon/)
  if (detail) expect(html).toContain('task-detail')
})

it('carries no button beside its status, whatever the thread waits for: the row is one thing to click', () => {
  const asking = {
    ...task,
    status: 'needs-input',
    inputSummary: {
      count: 1,
      approvals: 1,
      connectors: 0,
      requests: [{ sessionId: 's', requestId: 'r', kind: 'approval', title: 'Run pnpm test' }],
    },
  } as Task
  const queued = { ...task, hold: { kind: 'room', next: false, since: 1 } } as unknown as Task
  const paused = { ...task, goalState: { status: 'paused', sessionId: 's' } } as unknown as Task
  for (const own of [asking, queued, paused]) {
    const html = renderToStaticMarkup(TaskRow({ task: own, wide: true }))
    const labels = [...html.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((match) => match[1])
    expect(labels).toEqual(['Thread actions', 'Mark thread done'])
  }
})

it('lets go of the focus after a mouse click, and keeps it after a key press', () => {
  const blur = vi.fn()
  const click = (detail: number) => releasePointerFocus({ detail, currentTarget: { blur } } as never)
  click(0)
  expect(blur).not.toHaveBeenCalled()
  click(1)
  expect(blur).toHaveBeenCalledOnce()
})

it('leaves out that the project started a thread in its own list', () => {
  const started = { ...task, startedFrom: { groupId: 'g', taskId: 'chat', title: 'Plan' } } as Task
  const marked = (ofChat?: boolean) =>
    elements(TaskRow({ task: started, projectName: 'ramu', ofChat })).some((node) => node.type === GitFork)
  expect(marked(true)).toBe(false)
  expect(marked()).toBe(true)
})

it('names every host in a project’s list by its real name, whichever computer it is read on', () => {
  const pullRequest = { number: 568, state: 'open', stage: 'review-required', url: 'u' } as Task['pullRequest']
  const text = (more: Partial<Task> = {}) =>
    renderToStaticMarkup(TaskRow({ task: { ...task, ...more }, projectName: 'ramu', wide: true, ofChat: true }))
      .match(/task-detail.*/)![0]
      .replace(/<[^>]*>/g, '')
  const on = (own: { name: string; local?: boolean; ownName?: string }, ...others: { name: string }[]) => {
    state.computers = {
      computers: [{ id: state.host.id, ...own }, ...others.map((host) => ({ id: host.name, ...host }))],
    } as typeof state.computers
  }
  // On the computer the thread runs on, then on another one that is paired with it.
  on({ name: 'This host', local: true, ownName: 'studio.local' }, { name: 'laptop' })
  expect(text({ pullRequest })).toMatch(/ramu·studio·.*#568/)
  on({ name: 'studio.local' }, { name: 'This host' })
  expect(text({ pullRequest })).toMatch(/ramu·studio·.*#568/)
  expect(text({ branch: 'fix/login' })).toMatch(/ramu·studio·.*fix\/login/)
  // Nothing better is known for it.
  on({ name: 'This host', local: true }, { name: 'laptop' })
  expect(text()).toContain('ramu·This host')
  // One host: the same name on every row would say nothing.
  on({ name: 'This host', local: true, ownName: 'studio' })
  expect(text()).not.toMatch(/studio|This host/)
  state.host = { id: 'remote', status: 'offline' }
  on({ name: 'studio' }, { name: 'laptop' })
  expect(text()).toContain('ramu·studio · Offline')
  // The project summary's one line stays short.
  const short = renderToStaticMarkup(TaskRow({ task, projectName: 'ramu', oneLine: true, ofChat: true }))
  expect(short).not.toContain('studio')
})
