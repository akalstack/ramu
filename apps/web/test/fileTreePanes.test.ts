// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { createElement, Fragment, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GitStatusEntry, ViewDescriptor } from '@ramu/shared/types'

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

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn(), copyText: vi.fn() }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    ui: { activeTaskId: panelState.activeTaskId, sidebar: 'explorer' },
    bindings: panelState.bindings,
    binding: () => undefined,
    task: () => undefined,
    workspaceOf: (taskId: string) => taskId,
    openView: vi.fn(),
    taskUi: {},
  }),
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
vi.mock('../src/git/reviews', () => ({ openReview: vi.fn(), useReviews: () => ({ reviews: [] }) }))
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
  NO_CHANGES_PX: 28,
  NoChanges: () => createElement('p', null, 'No changes'),
}))
vi.mock('../src/sidebar/explorer/ScratchpadTree', async () => {
  const { SectionFrame } = await import('../src/components/stacked-sections')
  return {
    useScratchpad: () => ({ listing: { files: [] }, refresh() {} }),
    ScratchpadSection: () => createElement(SectionFrame, { label: 'Scratchpad', children: 'drafts' }),
  }
})

const { ExplorerTab, FileTree, WorkspaceColumn } = await import('../src/workspace/WorkspaceTools')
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
          section.querySelector('[aria-expanded]')!.getAttribute('aria-expanded') === 'true' ? 'open' : 'folded',
          Math.round(heightOf(section.closest('[data-panel]')!)),
        ],
      ]),
  )
const changed = [{ path: 'src/beds.ts', unstaged: 'modified' }] as GitStatusEntry[]
const read = (entries: GitStatusEntry[]) => (git.statuses = [{ repoId: 'r1', status: { entries } }])

const file = { kind: 'file', id: 'f', repoId: 'r1', path: 'README.md' } as ViewDescriptor
const diff = { kind: 'diff', id: 'd', repoId: 'r1', path: 'src/beds.ts', staged: false } as ViewDescriptor
/** What the panel mounts: the Files tab's own tree, out of sight once a view opens, and the tree beside that view. */
const panel = (beside: ReactNode) =>
  createElement(
    Fragment,
    null,
    createElement('div', beside ? { 'data-out-of-sight': '' } : { 'data-testid': 'tree' }, createElement(ExplorerTab)),
    beside && createElement('div', { 'data-testid': 'tree', key: 'beside' }, beside),
  )

it.each([
  ['a file', createElement(WorkspaceColumn, { tool: 'explorer', shown: file })],
  ['a diff', createElement(WorkspaceColumn, { tool: 'scm', shown: diff })],
  ['the Changes tab', createElement(FileTree, { taskId: 't1', tab: 'changes', unchanged: false, changed: 'rows' })],
] as [string, ReactNode][])('folds and opens sections beside %s as with nothing open', async (_name, beside) => {
  read(changed)
  const view = await show(panel(null))
  await view.update(panel(beside))
  // The same tree is mounted twice now; the one on screen must answer to its own headings.
  const tree = view.getByTestId('tree')
  if (sections(tree)['Changed files']![0] === 'open') await toggle(tree, 'Changed files')
  expect(sections(tree)).toEqual({
    'Changed files': ['folded', 32],
    'All files': ['open', 936],
    Scratchpad: ['folded', 32],
  })
  await toggle(tree, 'All files')
  expect(sections(tree)).toEqual({
    'Changed files': ['folded', 32],
    'All files': ['folded', 936],
    Scratchpad: ['folded', 32],
  })
  await toggle(tree, 'Changed files')
  await toggle(tree, 'Scratchpad')
  expect(sections(tree)).toEqual({
    'Changed files': ['open', 581],
    'All files': ['folded', 32],
    Scratchpad: ['open', 387],
  })
})

it('keeps folds and sizes when a file opens and closes', async () => {
  read(changed)
  const view = await show(panel(null))
  await toggle(view.getByTestId('tree'), 'Scratchpad')
  const before = sections(view.getByTestId('tree'))
  await view.update(panel(createElement(WorkspaceColumn, { tool: 'explorer', shown: file })))
  expect(sections(view.getByTestId('tree'))).toEqual(before)
  await toggle(view.getByTestId('tree'), 'Changed files')
  const after = sections(view.getByTestId('tree'))
  expect(after['Changed files']![0]).toBe('open')
  await view.update(panel(null))
  expect(sections(view.getByTestId('tree'))).toEqual(after)
})

it('draws the same sections in Files and Changes, where only which one starts open differs', async () => {
  const draw = async (tab: 'files' | 'changes') => {
    const view = await show(createElement(FileTree, { taskId: 't1', tab, unchanged: false, changed: 'rows' }))
    const result = { filter: !!view.queryByLabelText('Filter files'), sections: sections(view.container) }
    cleanup()
    return result
  }
  const files = await draw('files')
  const changes = await draw('changes')
  expect(files.filter && changes.filter).toBe(true)
  expect(Object.keys(files.sections)).toEqual(['Changed files', 'All files', 'Scratchpad'])
  expect(Object.keys(changes.sections)).toEqual(Object.keys(files.sections))
  expect(files.sections['Changed files']![0]).toBe('folded')
  expect(changes.sections['Changed files']![0]).toBe('open')
  expect(changes.sections['All files']![0]).toBe('open')
})

it('folds Changed files while nothing has changed, without flickering or remembering it', async () => {
  const tree = (unchanged: boolean | undefined) =>
    createElement(FileTree, { taskId: 't1', tab: 'changes', unchanged, changed: 'rows' })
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

  // Opened by hand it stays open, first at the height of its one line.
  await toggle(view.container, 'Changed files')
  expect(sections(view.container)['Changed files']).toEqual(['open', 60])
  await view.update(tree(false))
  expect(state()).toBe('open')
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
    createElement(FileTree, { taskId: 't1', tab: 'files', hasRepo: false, unchanged: true, changed: null }),
  )
  expect(Object.keys(sections(view.container))).toEqual(['All files', 'Scratchpad'])
  expect(view.queryByRole('region', { name: 'Changed files' })).toBeNull()
})

it('keeps the chat project picker, selected checkout, and Changed files beside an opened file', async () => {
  panelState.activeTaskId = 'chat-1'
  panelState.picker = {
    isChat: true,
    showPicker: true,
    options: [],
    target: { kind: 'project', value: 'project:p-ramu', contextId: 'project:p-ramu', label: 'ramu' },
    setTarget: vi.fn(),
  }
  const borrowedFile = {
    kind: 'file',
    id: 'f-ramu',
    repoId: 'r-ramu',
    path: 'CODE_OF_CONDUCT.md',
    taskId: 'project:p-ramu',
  } as ViewDescriptor
  const view = await show(panel(null))
  const filesTree = view.getByTestId('tree')
  expect(within(filesTree).getByTestId('chat-project-picker').textContent).toBe('ramu')
  expect(within(filesTree).getByRole('region', { name: 'Changed files' })).toBeTruthy()
  expect(within(filesTree).getByText('explorer').getAttribute('data-target')).toBe('project:p-ramu')
  expect(within(filesTree).getByText('explorer').getAttribute('data-view')).toBe('chat-1')

  await view.update(panel(createElement(WorkspaceColumn, { tool: 'explorer', shown: borrowedFile })))
  const besideTree = view.getByTestId('tree')
  expect(within(besideTree).getByTestId('chat-project-picker').textContent).toBe('ramu')
  expect(within(besideTree).getByRole('region', { name: 'Changed files' })).toBeTruthy()
  expect(within(besideTree).getByText('explorer').getAttribute('data-target')).toBe('project:p-ramu')
  expect(within(besideTree).getByText('explorer').getAttribute('data-view')).toBe('chat-1')
})

it('omits the chat project picker for a regular thread in both Files and beside a file', async () => {
  const view = await show(panel(null))
  expect(within(view.getByTestId('tree')).queryByTestId('chat-project-picker')).toBeNull()
  expect(within(view.getByTestId('tree')).getByText('explorer').getAttribute('data-target')).toBe('t1')

  await view.update(panel(createElement(WorkspaceColumn, { tool: 'explorer', shown: file })))
  expect(within(view.getByTestId('tree')).queryByTestId('chat-project-picker')).toBeNull()
  expect(within(view.getByTestId('tree')).getByText('explorer').getAttribute('data-target')).toBe('t1')
})
