// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GitStatusEntry, ViewDescriptor } from '@ramu/shared/types'

/** What the host answers, by method; anything else is still being read. */
const answers = vi.hoisted(() => ({}) as Record<string, unknown>)
const git = vi.hoisted(() => ({ statuses: [] as { repoId: string; status: { entries: unknown[] } }[] }))
const panelState = vi.hoisted(() => ({
  activeTaskId: 't1',
  bindings: {
    t1: [{ repoId: 'r1', repoName: 'garden', cwd: '/garden', setupState: 'ready' }],
    'chat-1': [{ repoId: 'general', repoName: 'Thread files', cwd: '/chat-1', setupState: 'ready', folderOnly: true }],
    'project:p-ramu': [{ repoId: 'r-ramu', repoName: 'ramu', cwd: '/ramu', setupState: 'ready' }],
  } as Record<string, { repoId: string; repoName: string; cwd: string; setupState: string; folderOnly?: boolean }[]>,
  picker: {
    isChat: false,
    showPicker: false,
    options: [] as unknown[],
    target: { kind: 'chat', value: 't1', contextId: 't1', label: 'This chat' },
    setTarget: vi.fn(),
  },
  explorerCalls: [] as { targetTaskId?: string; viewTaskId?: string; readOnly?: boolean }[],
}))

vi.mock('../src/i18n', () => ({ useLanguage() {}, formatCount: String, t: (text: string) => text }))
vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn(), copyText: vi.fn() }))
const openView = vi.hoisted(() => vi.fn())
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    ui: { activeTaskId: panelState.activeTaskId, sidebar: 'explorer' },
    refreshBindings: vi.fn(async () => {}),
    bindings: panelState.bindings,
    binding: () => undefined,
    task: () => undefined,
    workspaceOf: (taskId: string) => taskId,
    openView,
    taskUi: {},
  }),
  useHostRuntime: () => ({ on: () => () => {} }),
  WorkspaceStore: ({ children }: { children: unknown }) => children,
}))
vi.mock('../src/workspace/panelTarget', () => ({
  useChatPanelTarget: () => panelState.picker,
  terminalTargetTitle: () => undefined,
  setSavedPanelTarget: vi.fn(),
}))
vi.mock('../src/workspace/ChatProjectPicker', () => ({
  ChatProjectPicker: ({ picker }: { picker: { target: { label: string } } }) =>
    createElement('div', { 'data-testid': 'chat-project-picker' }, picker.target.label),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn(async () => []) }) }))
vi.mock('../src/git/reviews', () => ({ useReviews: () => ({ reviews: [] }) }))
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQuery: ({ queryKey, enabled }: { queryKey: unknown[]; enabled?: boolean }) => ({
    data: enabled === false ? undefined : answers[String(queryKey[2])],
    refetch: vi.fn(),
  }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/changes/RepositoryPicker', () => ({ RepositoryPicker: () => null }))
vi.mock('../src/changes/useChangedFileActions', () => ({
  stashBlockedBy: () => null,
  useChangedFileActions: () => ({ busy: false }),
}))
vi.mock('../src/git/useGitChangeCount', () => ({ useGitChanges: () => git }))
vi.mock('../src/sidebar/SearchPanel', () => ({ SearchPanel: () => null }))
vi.mock('../src/sidebar/ExplorerPanel', () => ({
  ExplorerPanel: (props: { targetTaskId?: string; viewTaskId?: string; readOnly?: boolean }) => {
    panelState.explorerCalls.push(props)
    return createElement(
      'p',
      { 'data-target': props.targetTaskId ?? '', 'data-view': props.viewTaskId ?? '' },
      'explorer',
    )
  },
}))
vi.mock('../src/changes/ChangedFilesList', () => ({
  CHANGED_LIST: '',
  ChangedFilesList: ({
    entries,
    shown,
    onShow,
  }: {
    entries: GitStatusEntry[]
    shown: string | null
    onShow: (row: unknown) => void
  }) =>
    createElement(
      'ul',
      null,
      entries.map((entry) =>
        createElement(
          'li',
          { key: entry.path },
          createElement(
            'button',
            { 'aria-current': shown === `u:${entry.path}`, onClick: () => onShow({ entry, staged: false }) },
            entry.path,
          ),
        ),
      ),
    ),
}))
vi.mock('../src/sidebar/explorer/ScratchpadTree', async () => {
  const { SectionFrame } = await import('../src/components/stacked-sections')
  return {
    useScratchpad: () => ({ listing: { files: [] }, refresh() {} }),
    ScratchpadSection: () => createElement(SectionFrame, { label: 'Scratchpad', children: 'drafts' }),
  }
})

const { FileColumn, FileTree } = await import('../src/workspace/WorkspaceTools')
const { changesChoice, changesKey, chooseChanges } = await import('../src/changes/changesChoice')
const { StackedSections, SectionFrame } = await import('../src/components/stacked-sections')

/** The pane's height less its two 1px dividers is 1000, so a percent is 10px. */
const PANE = 1002
const panels = (element: Element) =>
  [...element.parentElement!.children].filter((child) => child.matches('[data-panel]'))
const hidden = (element: Element) => !!element.closest('[data-out-of-sight]')

/** jsdom lays nothing out, so the panels' flex shares become heights here, and a tree out of sight has none. */
const heightOf = (element: Element): number => {
  if (hidden(element)) return 0
  if (element.matches('[data-group]')) return PANE
  if (!element.matches('[data-panel]')) return 0
  const grow = (panel: Element) => Number((panel as HTMLElement).style.flexGrow) || 0
  const total = panels(element).reduce((sum, panel) => sum + grow(panel), 0)
  return ((PANE - panels(element).length + 1) * grow(element)) / Math.max(1, total)
}

beforeEach(() => {
  localStorage.clear()
  // The scroll areas wait for animations, which jsdom has none of.
  Element.prototype.getAnimations ??= () => []
  git.statuses = []
  for (const method of Object.keys(answers)) delete answers[method]
  panelState.activeTaskId = 't1'
  panelState.explorerCalls = []
  panelState.picker = {
    isChat: false,
    showPicker: false,
    options: [],
    target: { kind: 'chat', value: 't1', contextId: 't1', label: 'This chat' },
    setTarget: vi.fn(),
  }
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private live = true
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element) {
        queueMicrotask(() => {
          if (this.live) act(() => this.callback([{ target, borderBoxSize: [] } as never], this as never))
        })
      }
      unobserve() {}
      disconnect() {
        this.live = false
      }
    },
  )
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return Math.round(heightOf(this))
  })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return Math.round(heightOf(this))
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 280,
      bottom: heightOf(this),
      width: 280,
      height: heightOf(this),
    } as DOMRect
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))))
const show = async (node: ReactNode) => {
  const view = render(node)
  await settle()
  return { ...view, update: async (next: ReactNode) => (view.rerender(next), await settle()) }
}
const heading = (tree: HTMLElement, name: string) => within(tree).getByRole('button', { name })
const toggle = async (tree: HTMLElement, name: string) => {
  fireEvent.click(heading(tree, name))
  await settle()
}
const sections = (tree: HTMLElement) =>
  Object.fromEntries(
    within(tree)
      .getAllByRole('region')
      .map((section) => [
        section.getAttribute('aria-label')!,
        [
          section.querySelector('[aria-expanded]')?.getAttribute('aria-expanded') === 'true' ? 'open' : 'folded',
          Math.round(heightOf(section.closest('[data-panel]')!)),
        ],
      ]),
  )
const changed = [{ path: 'src/beds.ts', unstaged: 'modified' }] as GitStatusEntry[]
const read = (entries: GitStatusEntry[]) => (git.statuses = [{ repoId: 'r1', status: { entries } }])

const files = { kind: 'explorer', id: 'e' } as ViewDescriptor
const file = { kind: 'file', id: 'f', repoId: 'r1', path: 'README.md' } as ViewDescriptor
const changes = { kind: 'scm', id: 's' } as ViewDescriptor
/** The column as the panel draws it beside the tab `shown`. */
const column = (shown: ViewDescriptor, taskId = 't1') =>
  createElement(FileColumn, { taskId, shown, visible: true, onPicked: vi.fn() })

it('is one column beside Files, a file and Changes: its rows, filter, folds and sizes stay', async () => {
  read(changed)
  const view = await show(column(files))
  await toggle(view.container, 'Scratchpad')
  await toggle(view.container, 'All files')
  const before = sections(view.container)
  const rows = view.getByRole('region', { name: 'Changed files' })
  const filter = view.getByLabelText('Filter files') as HTMLInputElement
  for (const tab of [file, changes, files]) {
    await view.update(column(tab))
    expect(sections(view.container)).toEqual(before)
    // The same elements, so nothing is drawn again, moves or loses its scroll place.
    expect(view.getByRole('region', { name: 'Changed files' })).toBe(rows)
  }
  fireEvent.change(filter, { target: { value: 'bed' } })
  await view.update(column(changes))
  expect(view.getByLabelText('Filter files')).toBe(filter)
  expect(filter.value).toBe('bed')
})

it('shows a changed file in the Changes tab, and marks it only there', async () => {
  read(changed)
  openView.mockClear()
  const view = await show(column(files))
  const row = view.getByRole('button', { name: 'src/beds.ts' })
  expect(row.getAttribute('aria-current')).toBe('false')
  fireEvent.click(row)
  expect(openView).toHaveBeenCalledWith('t1', { kind: 'scm' })
  expect(changesChoice(changesKey('local', 't1'))).toMatchObject({
    scope: 'uncommitted',
    file: { path: 'src/beds.ts', staged: false },
  })
  await view.update(column(changes))
  expect(row.getAttribute('aria-current')).toBe('true')
  openView.mockClear()
  fireEvent.click(row)
  expect(openView).not.toHaveBeenCalled()
})

it('lists the files of what the Changes tab compares, not the uncommitted ones', async () => {
  panelState.activeTaskId = 'branch'
  panelState.bindings.branch = [{ repoId: 'r1', repoName: 'garden', cwd: '/garden', setupState: 'ready' }]
  git.statuses = [
    { repoId: 'r1', status: { entries: [], branch: 'feature', upstream: null, oid: 'c1' } as { entries: unknown[] } },
  ]
  Object.assign(answers, {
    'git.commitBranchInfo': { branch: 'feature', defaultBranch: 'main' },
    'git.branches': [{ name: 'main', upstream: 'origin/main' }],
    'git.compareUpstream': {
      commit: null,
      files: [{ path: 'src/pond.ts', status: 'added', additions: 12, deletions: 0, patch: '@@' }],
    },
    'git.commitDetails': {
      commit: null,
      files: [{ path: 'src/path.ts', status: 'modified', additions: 1, deletions: 1, patch: '@@' }],
    },
  })
  const view = await show(column(changes, 'branch'))
  const region = () => view.getByRole('region', { name: 'Changed files' })
  expect(region().textContent).toBe('No changes')
  act(() => chooseChanges(changesKey('local', 'branch'), { scope: 'branch' }))
  await settle()
  expect(region().textContent).toContain('pond.ts')
  expect(region().textContent).toContain('+12')
  fireEvent.click(within(region()).getByRole('button', { name: /pond\.ts/ }))
  expect(changesChoice(changesKey('local', 'branch'))).toMatchObject({
    scope: 'branch',
    comparedFile: { path: 'src/pond.ts' },
  })
  act(() =>
    chooseChanges(changesKey('local', 'branch'), { scope: 'commits', commit: { oid: 'abcdef1234', title: 'Path' } }),
  )
  await settle()
  expect(region().textContent).toContain('path.ts')
  expect(region().textContent).not.toContain('pond.ts')
})

it('starts on the first repository with changes and stays on it once that one is clean', async () => {
  panelState.activeTaskId = 'two'
  panelState.bindings.two = ['r1', 'r2'].map((repoId) => ({
    repoId,
    repoName: repoId,
    cwd: `/${repoId}`,
    setupState: 'ready',
  }))
  git.statuses = [
    { repoId: 'r1', status: { entries: [] } },
    { repoId: 'r2', status: { entries: changed } },
  ]
  const view = await show(column(files, 'two'))
  expect(view.getByRole('button', { name: 'src/beds.ts' })).toBeTruthy()
  git.statuses = [
    { repoId: 'r1', status: { entries: [{ path: 'other.ts', unstaged: 'modified' }] } },
    { repoId: 'r2', status: { entries: [] } },
  ]
  await view.update(column(changes, 'two'))
  expect(view.queryByRole('button', { name: 'other.ts' })).toBeNull()
  // What another part of the window chooses, such as the Changes toolbar, is what the column lists.
  act(() => chooseChanges(changesKey('local', 'two'), { repoId: 'r1' }))
  expect(view.getByRole('button', { name: 'other.ts' })).toBeTruthy()
})

it('is one line for Changed files while nothing has changed, without flickering or remembering it', async () => {
  const tree = (unchanged: boolean | undefined) =>
    createElement(FileTree, { filter: '', taskId: 't1', unchanged, changed: 'rows' })
  const view = await show(tree(true))
  const state = () => sections(view.container)['Changed files']![0]
  expect(state()).toBe('folded')
  // Reading the changes again leaves it as it was.
  await view.update(tree(undefined))
  expect(state()).toBe('folded')
  await view.update(tree(false))
  expect(state()).toBe('open')
  await view.update(tree(undefined))
  expect(state()).toBe('open')
  await view.update(tree(true))
  expect(state()).toBe('folded')
  expect(Object.keys(localStorage).filter((key) => key.startsWith('ramu.'))).toEqual([])

  // One quiet line stands for it, with nothing to unfold.
  expect(view.getByRole('region', { name: 'Changed files' }).textContent).toBe('No changes')
  expect(sections(view.container)['Changed files']![1]).toBe(32)
  // Folded by hand it stays so when changes come back.
  await view.update(tree(false))
  await toggle(view.container, 'Changed files')
  await view.update(tree(true))
  await view.update(tree(false))
  expect(state()).toBe('folded')
})

it('restores the sizes and folds an older version stored', async () => {
  const key = (id: string) => `ramu.layout.react-resizable-panels:stack-${id}:a:b:c`
  localStorage.setItem(key('old'), JSON.stringify({ a: 60, b: 20, c: 20 }))
  localStorage.setItem('ramu.sections.old', JSON.stringify({ c: true }))
  const section = (id: string) => ({
    id,
    size: 1,
    node: createElement(SectionFrame, { label: id, children: id }),
  })
  const stack = createElement(StackedSections, { id: 'new', formerId: 'old', sections: ['a', 'b', 'c'].map(section) })
  const view = await show(stack)
  expect(sections(view.container)).toEqual({ a: ['open', 726], b: ['open', 242], c: ['folded', 32] })
  await toggle(view.container, 'c')
  expect(sections(view.container)).toEqual({ a: ['open', 600], b: ['open', 200], c: ['open', 200] })
  // Once this version saves its own, those win.
  expect(localStorage.getItem('ramu.sections.new')).toBe('{"c":false}')
})

it('omits the Changed files section completely when there is no repository', async () => {
  const view = await show(
    createElement(FileTree, { filter: '', taskId: 't1', hasRepo: false, unchanged: true, changed: null }),
  )
  expect(Object.keys(sections(view.container))).toEqual(['All files', 'Scratchpad'])
  expect(view.queryByRole('region', { name: 'Changed files' })).toBeNull()
})

it('keeps the chat project picker and the picked checkout at the top of the column in every tab', async () => {
  panelState.activeTaskId = 'chat-1'
  panelState.picker = {
    isChat: true,
    showPicker: true,
    options: [{}, {}],
    target: { kind: 'project', value: 'project:p-ramu', contextId: 'project:p-ramu', label: 'ramu' },
    setTarget: vi.fn(),
  }
  const borrowed = { ...file, repoId: 'r-ramu', taskId: 'project:p-ramu' } as ViewDescriptor
  const view = await show(column(files, 'chat-1'))
  const picker = view.getByTestId('chat-project-picker')
  for (const tab of [files, borrowed, changes]) {
    await view.update(column(tab, 'chat-1'))
    expect(view.getByTestId('chat-project-picker')).toBe(picker)
    expect(view.getByRole('complementary').firstElementChild!.contains(picker)).toBe(true)
    expect(view.getByRole('region', { name: 'Changed files' })).toBeTruthy()
    expect(view.getByText('explorer').getAttribute('data-target')).toBe('project:p-ramu')
    expect(view.getByText('explorer').getAttribute('data-view')).toBe('chat-1')
  }
})

it('has no project picker for a regular thread', async () => {
  const view = await show(column(files))
  expect(view.queryByTestId('chat-project-picker')).toBeNull()
  expect(view.getByText('explorer').getAttribute('data-target')).toBe('t1')
})
