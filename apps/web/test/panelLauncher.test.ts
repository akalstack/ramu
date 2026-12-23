import { describe, expect, it } from 'vitest'
import type { TaskUiState, WorkspaceUiState } from '@ramu/shared/types'
import { closingPanel } from '@ramu/shared/workspace/panelClose'
import {
  emptyPanelKind,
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
  it('opens Changes when there are changes, else Files', () => {
    expect(emptyPanelKind(true)).toBe('scm')
    expect(emptyPanelKind(false)).toBe('explorer')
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
