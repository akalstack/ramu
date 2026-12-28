// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement, Fragment } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NO_PROJECT, type ChatGoal } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  task: {} as Record<string, unknown>,
  others: [] as Record<string, unknown>[],
  changes: { count: 0, added: 0, removed: 0, branch: 'main' as string | null, statuses: [] },
  sources: [] as { key: string; kind: string; label: string; count: number }[],
  pages: [] as Record<string, unknown>[],
  viewOnly: false,
  openTask: vi.fn(),
  openBeside: vi.fn(),
  led: [] as { host: string; task: Record<string, unknown> }[],
  openView: vi.fn(),
  showPullRequest: vi.fn(),
  select: vi.fn(),
  contents: {} as object,
}))
const NO_CONTENTS = {
  pullRequests: { total: 0, rows: [] },
  artifacts: { total: 0, rows: [] },
  routines: { routines: [], runs: [] },
}
vi.mock('../src/components/project-icon', () => ({
  ProjectIcon: ({ project }: { project: { id: string } }) => createElement('i', { 'data-project-icon': project.id }),
}))
vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), invokeOn: vi.fn(), ramu: { on: () => () => {} } }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'h', invoke: vi.fn() }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: state.select }) }))
vi.mock('../src/workspace/useWorkContents', () => ({
  useWorkHosts: () => [],
  useWorkContents: () => state.contents,
  useWorkList: (items: object) => items,
}))
vi.mock('../src/work/useChatWork', () => ({ useChatWork: () => ({ of: () => state.led }) }))
// How a row reads is hostTaskRow.test.ts's; here which rows there are and where they lead.
vi.mock('../src/sidebar/projects/TaskRow', () => ({
  TaskRow: ({ task, projectName, chat }: { task: { title: string }; projectName?: string; chat: { open(): void } }) =>
    createElement('button', { onClick: chat.open }, [task.title, projectName].filter(Boolean).join(' in ')),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => {
    const tasks = [state.task, ...state.others]
    return {
      tasks,
      task: (id: string) => tasks.find((task) => task.id === id),
      projectOf: () => ({ name: 'parcel-desk' }),
      bindings: { t: [{ repoId: 'r', setupState: 'ready' }] },
      openTask: state.openTask,
      openBeside: state.openBeside,
      openView: state.openView,
    }
  },
  useWorkspacesOf: (hosts: string[]) => hosts.map(() => ({ heldDone: { floor: 'end' } })),
  useWorkspaceOf: () => ({
    projects: [
      { id: 'p1', name: 'api' },
      { id: 'p2', name: 'web' },
    ],
  }),
  HostScope: ({ children }: { children: unknown }) => children,
}))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => state.viewOnly }))
vi.mock('../src/git/PullRequestsPage', () => ({ showPullRequest: state.showPullRequest }))
vi.mock('../src/git/CommitPushButton', () => ({
  CommitPushButton: () => (state.changes.count ? createElement('button', null, 'Commit & Push') : null),
}))
vi.mock('../src/git/useGitChangeCount', () => ({
  useGitChanges: () => state.changes,
  useGitChangeCount: () => state.changes.count,
}))
vi.mock('../src/git/usePullRequestSupport', () => ({ useFailedChecks: () => 2 }))
vi.mock('../src/workspace/useSourceCalls', () => ({ useSourceGroups: () => state.sources }))
// These rows have their own test (projectPlace.test.ts); here only whether they show counts.
vi.mock('../src/workspace/ProjectPlace', () => ({
  ProjectFolderRow: () => createElement('p', null, 'folder'),
  ProjectContextRows: () => createElement('p', null, 'context'),
  HostRow: () => createElement('p', null, 'host'),
  useOwnFolder: () => ({ folder: undefined }),
}))
// What the title's button does is ThreadProgress's own; here that the card offers the same step.
const step = vi.hoisted(() => ({ next: null as string | null, act: vi.fn() }))
vi.mock('../src/workspace/ThreadProgress', () => ({ useNextStep: () => ({ ...step, busy: false }) }))
vi.mock('../src/pages/pageIndex', () => ({
  usePageIndex: () => ({ pages: new Map(state.pages.map((page) => [page.id, page])), loaded: true }),
}))

const { SummaryPane } = await import('../src/workspace/ThreadSummary')
const { steadyRows } = await import('../src/workspace/SummaryThreads')
const { showThreadList } = await import('../src/workspace/threadListShown')
const { InSummary } = await import('../src/workspace/summarySlot')
const { GoalChip } = await import('../src/chat/GoalChip')
const { ThreadProgressRow, ThreadResults } = await import('../src/views/agent/components/SummaryRows')

const goal = (patch: Partial<ChatGoal> = {}): ChatGoal => ({
  id: 'g',
  objective: 'Labels print',
  status: 'active',
  turns: 1,
  reason: '',
  updatedAt: 1,
  ...patch,
})
const plan = [
  { content: 'Find it', status: 'completed' as const, priority: 'low' as const },
  { content: 'Run the tests', status: 'in_progress' as const, priority: 'low' as const },
]
const origin = { taskId: 't', groupId: 'g' }
const page = (id: string, sessionId: string) => ({
  id,
  title: `Page ${id}`,
  icon: '📦',
  sessionId,
  changedAt: Number(id),
})

/** The card with what the chat draws into it. */
async function show(shownGoal: ChatGoal | null = null, busy = false) {
  const slot = (name: Parameters<typeof InSummary>[0]['slot'], child: React.ReactNode) =>
    createElement(InSummary, { key: name, taskId: 't', slot: name, shown: !!child, children: child })
  await act(async () => {
    render(
      createElement(
        Fragment,
        null,
        createElement(SummaryPane, { taskId: 't' }),
        // Not in the card's order: the card decides it.
        slot('results', createElement(ThreadResults, { sessionId: 's', taskId: 't' })),
        slot('progress', busy && createElement(ThreadProgressRow, { entries: plan })),
        slot(
          'goal',
          shownGoal &&
            createElement(GoalChip, { goal: shownGoal, open: false, onOpenChange: vi.fn(), onControl: vi.fn() }),
        ),
        slot('agent', createElement('p', null, 'Opus 5.5')),
      ),
    )
  })
}
const rows = () =>
  [...document.querySelectorAll('[data-summary-row]')]
    .filter((slot) => slot.childElementCount)
    .map((slot) => slot.getAttribute('data-summary-row'))
/** jsdom reads no `:has()` rule from the stylesheet, so a group without rows is told by its slots. */
const shownGroups = () =>
  [...document.querySelectorAll<HTMLElement>('.summary-group')].filter((group) =>
    group.querySelector('.summary-slot > *'),
  )
const text = (name: string) => document.querySelector(`[data-summary-row="${name}"]`)!.textContent

beforeEach(() => {
  Object.assign(state, {
    task: { id: 't', title: 'Tidy labels', status: 'running' },
    others: [],
    led: [],
    changes: { count: 0, added: 0, removed: 0, branch: 'main', statuses: [] },
    sources: [],
    pages: [],
    viewOnly: false,
    contents: NO_CONTENTS,
  })
  state.openTask.mockReset()
  state.openView.mockReset()
  state.openBeside.mockReset()
  state.showPullRequest.mockReset()
})
afterEach(cleanup)

function everything() {
  Object.assign(state.task, {
    pullRequest: {
      repoId: 'r',
      number: 241,
      title: 'Tidy',
      url: 'u',
      state: 'open',
      draft: false,
      stage: 'checks-failing',
      checks: 'failure',
    },
  })
  state.others = [
    { id: 'c', title: 'Finished', status: 'idle', doneAt: 5, startedFrom: origin, createdAt: 1 },
    { id: 'a', title: 'Working', status: 'running', startedFrom: origin, createdAt: 2 },
    { id: 'b', title: 'Asks', status: 'needs-input', startedFrom: origin, createdAt: 3 },
  ]
  state.changes = { count: 4, added: 108_644, removed: 1_944, branch: 'ramu/pull-request-views', statuses: [] }
  state.sources = [
    { key: 'linear', kind: 'connector', label: 'Linear', count: 3 },
    { key: 'figma', kind: 'connector', label: 'Figma', count: 2 },
  ]
  state.pages = [page('1', 's'), page('2', 'other'), page('3', 's'), page('4', 's'), page('5', 's')]
}

it('shows a new thread as little more than its agent', async () => {
  await show()
  expect(rows()).toEqual(['state', 'agent', 'host'])
  expect(screen.queryByText('No changes')).toBeNull()
  expect(screen.queryByText('Add a source')).toBeNull()
})

it('shows everything in order: now, what came of it, then what it runs on', async () => {
  everything()
  await show(goal(), true)
  expect(rows()).toEqual([
    ...['state', 'goal', 'progress'],
    ...['changes', 'commit', 'pull-request', 'results', 'threads'],
    ...['agent', 'host', 'sources'],
  ])
  // Each part says what it is, and a part with nothing in it is not there.
  const headings = () =>
    shownGroups().map((group) => within(group).getByRole('heading', { level: 3 }).firstChild!.textContent)
  expect(headings()).toEqual([
    ...['State', 'Goal', 'Plan', 'Changes', 'Artifacts', 'Threads'],
    ...['Models used', 'About', 'Sources'],
  ])
  expect(text('progress')).toBe('1 of 2Run the tests')
})

it('says how the thread stands and takes its next step from there', async () => {
  Object.assign(state.task, { status: 'needs-input', inputSummary: { requests: 1 } })
  step.next = 'answer'
  await show()
  expect(text('state')).toContain('Waiting on you')
  fireEvent.click(screen.getByRole('button', { name: 'Answer' }))
  expect(step.act).toHaveBeenCalled()
  step.next = null
})

it('keeps where it works and its id behind ⋯, and only the copies for a device that only reads', async () => {
  const open = async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    const menu = await screen.findByRole('menu')
    return within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent?.trim())
  }
  expect(await open()).toEqual(['Open terminal here', 'Copy thread ID'])
  cleanup()
  state.viewOnly = true
  expect(await open()).toEqual(['Copy thread ID'])
})

it('keeps the end of a long branch and shortens large counts, with both whole on hover', async () => {
  everything()
  await show()
  expect(text('changes')).toBe('pull-request-views+108.6k−1,944')
  expect(screen.getByTitle('parcel-desk · ramu/pull-request-views')).toBeTruthy()
  expect(screen.getByTitle('108,644 lines added, 1,944 lines removed')).toBeTruthy()
})

it('says how many checks failed as the pull request’s one status, and any other status in its own words', async () => {
  everything()
  await show()
  expect(text('pull-request')).toBe('#241 Tidy2 failing')
  cleanup()
  Object.assign(state.task.pullRequest as object, { stage: 'conflicts' })
  await show()
  expect(text('pull-request')).toBe('#241 TidyHas conflicts')
})

it('sums up several pull requests, and opens any of them beside the conversation', async () => {
  everything()
  const other = (number: number, stage: string, open = true) => ({
    ...(state.task.pullRequest as object),
    ...{ number, title: `Change ${number}`, url: `u${number}`, stage, state: open ? 'open' : 'merged' },
  })
  Object.assign(state.task.pullRequest as object, {
    otherCount: 5,
    counts: { 'checks-failed': 1, 'checks-running': 3, merged: 2 },
    others: [other(8, 'checks-pending'), other(7, 'checks-pending'), other(6, 'checks-pending')],
  })
  await show()
  expect(text('pull-request')).toBe(
    '1 failed·3 checks running·2 mergedChecks failed#241 TidyChecks running#8 Change 8Checks running#7 Change 71 more open',
  )
  fireEvent.click(screen.getByRole('button', { name: /#8 Change 8/ }))
  expect(state.openView).toHaveBeenCalledWith('t', expect.objectContaining({ kind: 'pull-request', number: 8 }))
})

it('opens the thread’s pull request as a tab beside the conversation, not on the page', async () => {
  everything()
  await show()
  fireEvent.click(screen.getByRole('button', { name: /#241 Tidy/ }))
  expect(state.openView).toHaveBeenCalledWith('t', {
    kind: 'pull-request',
    repoId: 'r',
    url: 'u',
    number: 241,
    title: 'Tidy',
  })
  expect(state.showPullRequest).not.toHaveBeenCalled()
  expect(state.openTask).not.toHaveBeenCalled()
})

it('names what the thread made and opens the list of it, or the one thing by name', async () => {
  everything()
  await show()
  expect(text('results')).toBe('Page 5, Page 4, Page 3, Page 14')
  fireEvent.click(screen.getByRole('button', { name: /^Page 5, Page 4/ }))
  expect(state.openView).toHaveBeenCalledWith('t', { kind: 'outputs' })
  cleanup()
  state.pages = [page('5', 's'), page('2', 'other')]
  await show()
  fireEvent.click(screen.getByRole('button', { name: /Page 5/ }))
  expect(state.openView).toHaveBeenCalledWith('t', { kind: 'artifact', artifactId: '5', title: 'Page 5' })
})

it('leaves a chat’s threads to its panel, and says where a project works only for a project', async () => {
  everything()
  await show()
  expect(rows()).not.toContain('folder')
  cleanup()
  Object.assign(state.task, { projectId: NO_PROJECT, channel: 'app' })
  await show()
  expect(rows()).not.toContain('threads')
  expect(rows().slice(-5)).toEqual(['folder', 'context', 'agent', 'host', 'sources'])
})

it('lists the started threads that are at work or ask something, and opens the list of them all', async () => {
  everything()
  await show()
  expect(text('threads')).toBe('AsksWorkingView all3')
  expect(screen.getByRole('heading', { name: 'Threads1 working · 1 needs you' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Asks' }))
  expect(state.openTask).toHaveBeenCalledWith('b')
  fireEvent.click(screen.getByRole('button', { name: /^View all/ }))
  expect(state.openView).toHaveBeenCalledWith('t', { kind: 'started' })
  expect(text('threads')).toBe('AsksWorkingView all3')
})

const led = (id: string, more: Record<string, unknown> = {}) => ({
  host: 'h',
  task: { id, title: id, status: 'running', projectId: 'p1', createdAt: 1, lastActiveAt: 1, ...more },
})
const project = () => Object.assign(state.task, { projectId: NO_PROJECT, channel: 'app' })

it('lists a project’s pressing threads, three at most, and opens them beside it', async () => {
  project()
  state.led = [
    ...['a', 'b', 'c', 'd', 'e', 'f'].map((id, index) => led(id, { createdAt: index })),
    led('asks', { status: 'needs-input', projectId: 'p2' }),
    led('done', { status: 'idle', doneAt: 4 }),
  ]
  await show()
  // Several repositories, so each row says which.
  expect(text('threads')).toBe('a in apib in apic in apiView all8')
  fireEvent.click(screen.getByRole('button', { name: 'a in api' }))
  expect(state.openBeside).toHaveBeenCalledWith('t', { host: 'h', taskId: 'a' })
  fireEvent.click(screen.getByRole('button', { name: /^View all/ }))
  expect(state.openView).toHaveBeenCalledWith('t', { kind: 'threads', id: 'threads' })
})

it('names a project’s threads that ask first, with what they ask, and opens one at its question', async () => {
  const request = { requestId: 'r1', sessionId: 's2', kind: 'question', title: 'Which port?' }
  project()
  state.led = [
    led('works'),
    led('approves', { status: 'needs-input', inputSummary: { count: 2, approvals: 2, requests: [] } }),
    led('asks', { status: 'needs-input', inputSummary: { count: 1, approvals: 0, requests: [request] } }),
    led('failed', { status: 'failed' }),
  ]
  await show()
  expect(rows().slice(0, 2)).toEqual(['state', 'needs-you'])
  expect(text('needs-you')).toBe('asksWhich port?approves2 approvals needed')
  // Named above, so the threads below leave them out and still count them.
  expect(text('threads')).toBe('failedworksView all4')
  expect(screen.getByRole('heading', { name: 'Threads1 working · 3 need you' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^asks/ }))
  expect(state.select).toHaveBeenCalledWith('h', { kind: 'task', taskId: 'asks', sessionId: 's2', requestId: 'r1' })
  cleanup()
  state.led = [led('works')]
  await show()
  expect(rows()).not.toContain('needs-you')
})

it.each([1, 3, 4])(
  'lists a project’s results, three of %i at most, and opens the rest in their tabs',
  async (count) => {
    project()
    const ids = Array.from({ length: count }, (_, index) => `${index + 1}`)
    const pull = (id: string) => ({ number: Number(id), title: 'Tidy', url: `u${id}`, state: 'open', draft: false })
    state.contents = {
      pullRequests: { total: count, rows: ids.map((id) => ({ host: 'h', threadId: 't2', pullRequest: pull(id) })) },
      artifacts: { total: count, rows: ids.map((id) => ({ id, icon: '📦', title: `Page ${id}` })) },
      routines: { routines: ids.map((id) => ({ id, name: `Routine ${id}` })), runs: [] },
    }
    await show()
    for (const [row, kind] of [
      ['pulls', 'pulls'],
      ['results', 'outputs'],
      ['routines', 'routines'],
    ] as const) {
      const buttons = [...document.querySelectorAll<HTMLElement>(`[data-summary-row="${row}"] button`)]
      expect(buttons).toHaveLength(count > 3 ? 4 : count)
      if (count < 4) continue
      expect(buttons.at(-1)!.textContent).toBe('View all4')
      fireEvent.click(buttons.at(-1)!)
      expect(state.openView).toHaveBeenLastCalledWith('t', { kind })
    }
    fireEvent.click(screen.getByRole('button', { name: /Page 1/ }))
    expect(state.openView).toHaveBeenLastCalledWith('t', { kind: 'artifact', artifactId: '1', title: 'Page 1' })
  },
)

it('shows only the way to a project’s threads while all of them rest', async () => {
  project()
  state.led = [led('ended', { status: 'idle' }), led('done', { status: 'idle', doneAt: 4 })]
  await show()
  expect(text('threads')).toBe('View all2')
  cleanup()
  state.led = []
  await show()
  expect(rows()).not.toContain('threads')
})

it('keeps to the totals while the Threads tab lists them', async () => {
  project()
  state.led = [led('a')]
  await show()
  expect(rows()).toContain('threads')
  let hide = () => {}
  act(() => void (hide = showThreadList('h', 't')))
  expect(rows()).not.toContain('threads')
  expect(screen.getByRole('heading', { name: 'Threads1 working' })).toBeTruthy()
  act(() => hide())
  expect(text('threads')).toBe('aView all1')
})

it('leaves a thread that ended in its place for a moment, and while the list is pointed at', () => {
  const all = { exists: () => true, ended: new Set<string>(), pointed: false }
  expect(steadyRows([], ['a', 'b', 'c', 'd', 'e', 'f'], all)).toEqual(['a', 'b', 'c'])
  expect(steadyRows(['a', 'b', 'c'], ['a', 'c'], all)).toEqual(['a', 'b', 'c'])
  expect(steadyRows(['a', 'b', 'c'], ['a', 'c'], { ...all, ended: new Set(['b']) })).toEqual(['a', 'c'])
  // Nothing moves under the pointer: a new row only joins at the end.
  const pointed = { ...all, ended: new Set(['b']), pointed: true }
  expect(steadyRows(['a', 'b'], ['new', 'a', 'd'], pointed)).toEqual(['a', 'b', 'new'])
  // One that was archived or deleted has nothing left to show.
  expect(steadyRows(['a', 'b'], ['a'], { ...pointed, exists: (key) => key !== 'b' })).toEqual(['a'])
})

it('names the sources and opens their tab', async () => {
  everything()
  await show()
  expect(text('sources')).toBe('Linear, Figma')
  fireEvent.click(screen.getByRole('button', { name: 'Linear, Figma' }))
  expect(state.openView).toHaveBeenCalledWith('t', { kind: 'sources' })
})

it('sets every row in the size of the controls, a step under the conversation', async () => {
  everything()
  await show(goal(), true)
  const card = document.querySelector('aside')!
  for (const words of [
    'Labels print',
    '1 of 2',
    'pull-request-views',
    '#241 Tidy',
    'Page 5, Page 4, Page 3, Page 1',
    // A thread's row is hostTaskRow.test.ts's.
    'View all',
    'Linear, Figma',
  ]) {
    const row = within(card).getByText(words).closest('.h-8')
    expect(row?.classList.contains('text-control'), words).toBe(true)
  }
  expect(card.innerHTML).not.toMatch(/--font-chat|text-chat|text-body/)
})

it('keeps a paused goal in its place with its state', async () => {
  await show(goal({ status: 'paused', pausedBy: 'user' }))
  expect(rows()).toEqual(['state', 'goal', 'agent', 'host'])
  expect(text('goal')).toBe('Labels printPaused')
})

it('leaves out Commit & Push for a viewer and keeps the rest', async () => {
  everything()
  state.viewOnly = true
  await show(goal())
  expect(rows()).toEqual([
    ...['state', 'goal', 'changes', 'pull-request', 'results', 'threads'],
    ...['agent', 'host', 'sources'],
  ])
})
