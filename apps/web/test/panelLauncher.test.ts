import { describe, expect, it } from 'vitest'
import { NO_PROJECT, type Task, type TaskUiState, type ViewDescriptor, type WorkspaceUiState } from '@ramu/shared/types'
import { closingPanel } from '@ramu/shared/workspace/panelClose'
import {
  chatTabs,
  needsCheckout,
  effectiveTaskUi,
  type ContentView,
  panelPlaces,
  launcherUrl,
  openPlaceViews,
  columnFor,
  PANEL_PLACES,
  panelMenuResults,
  panelTabs,
  withoutLauncher,
  withoutUnknownViews,
} from '../src/workspace/workspaceModel'

describe('the panel tab strip', () => {
  it('shows one tab for a split terminal group beside the other tabs', () => {
    const state: TaskUiState = {
      views: [
        { id: 'chat', kind: 'agent', sessionId: 's' },
        { id: 'one', kind: 'terminal' },
        { id: 'two', kind: 'terminal' },
        { id: 'other', kind: 'terminal' },
        { id: 'a', kind: 'file', repoId: 'repo', path: 'a' },
      ],
      activeViewId: 'a',
      terminalGroups: [{ id: 'one', terminalIds: ['one', 'two'], layout: 'vertical' }],
    }
    expect(panelTabs(state).map((view) => view.id)).toEqual(['one', 'other', 'a'])
  })

  it('puts the one file column beside Files, a file and every change, and none beside a terminal', () => {
    expect(columnFor({ id: 'e', kind: 'explorer' })).toBe('own')
    expect(columnFor({ id: 'a', kind: 'file', repoId: 'repo', path: 'a' })).toBe('own')
    expect(columnFor({ id: 's', kind: 'scm' })).toBe('own')
    expect(columnFor({ id: 'd', kind: 'diff', repoId: 'repo', path: 'a', staged: false })).toBe('own')
    expect(columnFor({ id: 'c', kind: 'checkout', taskId: 'another' })).toBe('other')
    expect(columnFor({ id: 't', kind: 'terminal' })).toBeNull()
    expect(columnFor(null)).toBeNull()
  })
})

describe('the + menu', () => {
  const labels: Record<string, string> = {
    threads: 'Threads',
    pulls: 'Pull requests',
    outputs: 'Attachments & artifacts',
    agents: 'Agents',
    routines: 'Routines',
    changes: 'Changes',
    files: 'Files',
    terminal: 'Terminal',
    browser: 'Browser',
    aside: 'Aside',
    computer: 'Computer',
    device: 'Test device',
    sources: 'Sources',
  }

  it('opens only text that is clearly an address', () => {
    expect(launcherUrl('https://example.com/a')).toBe('https://example.com/a')
    expect(launcherUrl(' localhost:5173/x ')).toBe('http://localhost:5173/x')
    expect(launcherUrl('example.com')).toBe('https://example.com')
    expect(launcherUrl('App.tsx:12')).toBeNull()
    expect(launcherUrl('retry orders')).toBeNull()
    expect(launcherUrl('')).toBeNull()
  })

  it('lists every place when empty, and searches URL, places and files when typing', () => {
    const files = [
      { repoId: 'r', path: 'src/app.tsx' },
      { repoId: 'r', path: 'docs/terminal.md' },
    ]
    const empty = panelMenuResults({ query: '', places: PANEL_PLACES, files, labelOf: (p) => labels[p]! })
    expect(empty.map((r) => r.key)).toEqual(PANEL_PLACES.map((p) => `place:${p}`))

    const term = panelMenuResults({ query: 'term', places: PANEL_PLACES, files, labelOf: (p) => labels[p]! })
    expect(term.map((r) => r.key)).toEqual(['place:terminal', 'file:r:docs/terminal.md'])

    const url = panelMenuResults({
      query: 'localhost:3000',
      places: PANEL_PLACES,
      files,
      labelOf: (p) => labels[p]!,
    })
    expect(url[0]).toEqual({ key: 'url:http://localhost:3000', kind: 'url', url: 'http://localhost:3000' })
  })

  it('marks places that already have an open tab', () => {
    const open = openPlaceViews(
      [
        { id: 'c', kind: 'agent', sessionId: 's1' },
        { id: 'f', kind: 'explorer' },
        { id: 'd', kind: 'scm' },
        { id: 't', kind: 'terminal' },
        { id: 'a1', kind: 'aside', sessionId: 's1' },
        { id: 'a2', kind: 'aside', sessionId: 's2' },
        { id: 'm', kind: 'screen', screen: 'computer' },
      ],
      's1',
    )
    expect([...open].sort()).toEqual(['aside', 'changes', 'computer', 'files', 'terminal'])
    expect(openPlaceViews([{ id: 'a2', kind: 'aside', sessionId: 's2' }], 's1').has('aside')).toBe(false)
  })
})

describe('empty panel and legacy layouts', () => {
  const contexts = (tasks: Task[], taskUi: Record<string, TaskUiState>) =>
    effectiveTaskUi(tasks, taskUi, (ctx) => (ctx === 't' ? 'project:p' : ctx))
  const thread = { id: 't', projectId: 'p' } as Task

  it('holds the start list while no tab is open, in a thread and before its first message', () => {
    const agent = { id: 'chat', kind: 'agent', sessionId: 's' } as const
    const empty = contexts([thread], {
      t: { views: [agent], activeViewId: null },
      'project:p': { views: [], activeViewId: 'start' },
    })
    expect(empty.t).toMatchObject({ views: [agent, { kind: 'start' }], activeViewId: 'start' })
    expect(empty['project:p']!.views).toEqual([{ kind: 'start', id: 'start' }])
    expect(panelTabs(empty.t!)).toEqual([])
    const files = { id: 'f', kind: 'explorer' } as const
    const open = contexts([thread], { 'project:p': { views: [files], activeViewId: 'f' } })
    expect(open.t!.views).toEqual([files])
    expect(open['project:p']!.views).toEqual([files])
  })

  it('leads a chat with its Threads tab instead', () => {
    const chat = { id: 'c', projectId: NO_PROJECT, channel: 'app' } as unknown as Task
    expect(contexts([chat], {}).c!.views).toEqual([{ kind: 'threads', id: 'threads' }])
  })

  it('shows a chat’s contents after Threads once they hold something, or while they are open', () => {
    const kinds = (views: ViewDescriptor[], ...filled: ContentView[]) =>
      chatTabs(views, new Set(filled)).map((view) => view.kind)
    const threads = { id: 'threads', kind: 'threads' } as const
    const files = { id: 'f', kind: 'explorer' } as const
    expect(kinds([threads, files])).toEqual(['threads', 'explorer'])
    expect(kinds([threads, files], 'routines', 'pulls')).toEqual(['threads', 'pulls', 'routines', 'explorer'])
    // Opened, it keeps its place and its own tab.
    const open = { id: 'x', kind: 'outputs' } as const
    expect(chatTabs([threads, files, open], new Set(['outputs']))).toEqual([threads, open, files])
    expect(kinds([threads, files, open])).toEqual(['threads', 'outputs', 'explorer'])
  })

  it('stays on the start list when its layout is saved', () => {
    const saved = { views: [{ id: 'x', kind: 'hologram' }], activeViewId: 'start' } as unknown as TaskUiState
    expect(withoutUnknownViews(saved).activeViewId).toBe('start')
  })

  it('leaves out what cannot open here', () => {
    const nothing = new Set<never>()
    const has = new Set(['pulls', 'outputs', 'agents', 'routines'] as const)
    const all = { threads: true, files: true, git: true, browser: true, session: true, has }
    expect(panelPlaces(all)).toEqual(PANEL_PLACES)
    // Before the first message there is a checkout, but no conversation.
    expect(panelPlaces({ ...all, threads: false, session: false, has: nothing })).toEqual([
      'changes',
      'files',
      'terminal',
      'browser',
    ])
    expect(panelPlaces({ ...all, git: false })).not.toContain('changes')
    // A device that may only look is refused the files and Git by the host.
    expect(panelPlaces({ ...all, files: false, has: nothing })).toEqual([
      'threads',
      'browser',
      'aside',
      'computer',
      'device',
      'sources',
    ])
  })

  it('closes the panel when the last non-agent tab closes', () => {
    const state: TaskUiState = {
      views: [
        { id: 'chat', kind: 'agent', sessionId: 's' },
        { id: 'files', kind: 'explorer' },
      ],
      activeViewId: 'files',
    }
    expect(closingPanel(state, ['files'])).toBe('editor')
    expect(closingPanel({ ...state, views: [...state.views, { id: 'scm', kind: 'scm' }] }, ['files'])).toBeNull()
  })

  it('ignores a saved New tab page or launcher flag from older versions', () => {
    const saved = {
      views: [
        { id: 'chat', kind: 'agent', sessionId: 's' },
        { id: 'old', kind: 'launcher' },
      ],
      activeViewId: 'old',
    } as unknown as TaskUiState
    expect(withoutUnknownViews(saved)).toEqual({
      views: [{ id: 'chat', kind: 'agent', sessionId: 's' }],
      activeViewId: 'chat',
    })
    const ui = { openTaskIds: [], activeTaskId: null, sidebar: 'projects', launcher: true } as WorkspaceUiState & {
      launcher?: boolean
    }
    expect(withoutLauncher(ui)).toEqual({ openTaskIds: [], activeTaskId: null, sidebar: 'projects' })
    expect('launcher' in withoutLauncher(ui)).toBe(false)
  })
})

describe('tabs that need a checkout', () => {
  it('opens an artifact in a project, which has no repository, and waits only for what a checkout draws', () => {
    for (const kind of ['artifact', 'routines', 'browser', 'aside'] as const) expect(needsCheckout(kind)).toBe(false)
    for (const kind of ['file', 'diff', 'git', 'conflict'] as const) expect(needsCheckout(kind)).toBe(true)
  })
})
