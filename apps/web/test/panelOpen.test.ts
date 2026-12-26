import { describe, expect, it } from 'vitest'
import type { TaskUiState, ViewDescriptor } from '@ramu/shared/types'
import { openFiles, openSourceControl, openSources } from '../src/workspace/panelOpen'
import {
  focus,
  panelTabs,
  placeView,
  viewKey,
  withToolView,
  withoutUnknownViews,
  type ViewInput,
} from '../src/workspace/workspaceModel'

/** The workspace store's tab rules as the panel sees them: one state, `openView` and `activateView` over it. */
function store(initial: TaskUiState = { views: [], activeViewId: null }) {
  const ws = {
    taskUi: { t: initial } as Record<string, TaskUiState>,
    openView(taskId: string, view: ViewInput) {
      const key = viewKey(view)
      const state = ws.taskUi[taskId]!
      const existing = view.kind === 'terminal' ? undefined : state.views.find((v) => viewKey(v) === key)
      const shown = existing ?? ({ ...view, id: `${view.kind}-${state.views.length}` } as TaskUiState['views'][number])
      ws.taskUi[taskId] = focus({ ...state, views: existing ? state.views : [...state.views, shown] }, shown)
    },
    activateView(taskId: string, viewId: string) {
      const state = ws.taskUi[taskId]!
      ws.taskUi[taskId] = focus(
        state,
        state.views.find((v) => v.id === viewId)!,
      )
    },
  }
  return ws
}
const kinds = (ws: ReturnType<typeof store>) => panelTabs(ws.taskUi.t!).map((v) => v.kind)

describe('the Explorer and Source control tabs', () => {
  it('keeps the terminal tab and its focus when Explorer opens after it', () => {
    const ws = store()
    ws.openView('t', { kind: 'terminal' })
    ws.openView('t', { kind: 'explorer' })
    expect(kinds(ws)).toEqual(['terminal', 'explorer'])
    expect(ws.taskUi.t!.views.find((v) => v.id === ws.taskUi.t!.activeViewId)?.kind).toBe('explorer')
  })

  it('keeps the Explorer tab when a terminal opens after it', () => {
    const ws = store()
    ws.openView('t', { kind: 'explorer' })
    ws.openView('t', { kind: 'terminal' })
    expect(kinds(ws)).toEqual(['explorer', 'terminal'])
  })

  it('has one Explorer and one Source control tab, and opening again shows the existing one', () => {
    const ws = store()
    ws.openView('t', { kind: 'explorer' })
    openSourceControl(ws, 't')
    ws.openView('t', { kind: 'terminal' })
    ws.openView('t', { kind: 'explorer' })
    openSourceControl(ws, 't')
    expect(kinds(ws)).toEqual(['explorer', 'scm', 'terminal'])
    expect(ws.taskUi.t!.activeViewId).toBe(ws.taskUi.t!.views.find((v) => v.kind === 'scm')!.id)
  })
})

describe('a layout saved with a tool open', () => {
  it('gets the tool as its tab, shown when no other tab was', () => {
    const saved: TaskUiState = { views: [{ id: 'a', kind: 'file', repoId: 'r', path: 'a' }], activeViewId: null }
    const next = withToolView(saved, 'scm', 'new')
    expect(next.views.map((v) => v.kind)).toEqual(['file', 'scm'])
    expect(next.activeViewId).toBe('new')
    expect(withToolView(undefined, 'search', 'x').views).toEqual([{ kind: 'explorer', id: 'x' }])
  })

  it('keeps the tab that was shown and does not add a second one', () => {
    const saved: TaskUiState = { views: [{ id: 't', kind: 'terminal' }], activeViewId: 't' }
    const next = withToolView(saved, 'explorer', 'new')
    expect(next.activeViewId).toBe('t')
    expect(next.views.map((v) => v.kind)).toEqual(['terminal', 'explorer'])
    expect(withToolView(next, 'explorer', 'again')).toBe(next)
  })
})

const doc = (path: string, preview = false): ViewDescriptor => ({ id: path, kind: 'file', repoId: 'r', path, preview })
const files: ViewDescriptor = { id: 'files', kind: 'explorer' }
const changes: ViewDescriptor = { id: 'changes', kind: 'scm' }
const shell: ViewDescriptor = { id: 'shell', kind: 'terminal' }
const placed = (views: ViewDescriptor[], activeViewId: string, shown: ViewDescriptor, dirty = {}) =>
  placeView({ views, activeViewId }, shown, { browsing: true, dirty }).map((view) => view.id)

it('adds no Files tab on restart when a search was left open beside a file', () => {
  const saved: TaskUiState = { views: [doc('a')], activeViewId: 'a' }
  expect(withToolView(saved, 'search', 'new')).toBe(saved)
})

describe('a file picked from the file column', () => {
  it('takes over the Files tab in place', () => {
    expect(placed([shell, files, changes], 'files', doc('a', true))).toEqual(['shell', 'a', 'changes'])
    // Also with preview tabs off, where every file is kept.
    expect(placed([shell, files, changes], 'files', doc('a'))).toEqual(['shell', 'a', 'changes'])
  })

  it('then takes over the tab of the last file looked at, also from Changes', () => {
    expect(placed([shell, doc('a', true), changes], 'a', doc('b', true))).toEqual(['shell', 'b', 'changes'])
    expect(placed([shell, doc('a', true), changes], 'changes', doc('b', true))).toEqual(['shell', 'b', 'changes'])
    // Files opened again from the + menu is left alone while the file beside it is the one replaced.
    expect(placed([doc('a', true), files], 'a', doc('b', true))).toEqual(['b', 'files'])
  })

  it('never replaces a kept file or one with unsaved edits, nor Changes', () => {
    expect(placed([doc('kept'), changes], 'kept', doc('b', true))).toEqual(['kept', 'changes', 'b'])
    expect(placed([doc('edited', true)], 'edited', doc('b', true), { edited: true })).toEqual(['edited', 'b'])
    expect(placed([changes], 'changes', doc('b', true))).toEqual(['changes', 'b'])
  })

  it('shows the tab it is already open in', () => {
    expect(placed([files, doc('a')], 'files', doc('a'))).toEqual(['files', 'a'])
  })
})

describe('Files and Changes', () => {
  it('turn into each other in place, keeping the other tabs', () => {
    expect(placed([shell, changes, doc('a')], 'changes', files)).toEqual(['shell', 'files', 'a'])
    expect(placed([shell, files, doc('a')], 'files', changes)).toEqual(['shell', 'changes', 'a'])
  })

  it('open beside any other tab, and show the tab that is there already', () => {
    expect(placed([changes, shell], 'shell', files)).toEqual(['changes', 'shell', 'files'])
    expect(placed([changes, files], 'changes', files)).toEqual(['changes', 'files'])
  })

  it('open Files from Changes, while beside a file only its list comes back', () => {
    const opened = (views: ViewDescriptor[], activeViewId: string) => {
      const calls: string[] = []
      openFiles(
        {
          taskUi: { t: { views, activeViewId } },
          setSidebar: (sidebar) => calls.push(sidebar),
          openView: (_taskId, view) => calls.push(`open ${view.kind}`),
        },
        't',
      )
      return calls
    }
    expect(opened([changes], 'changes')).toEqual(['explorer', 'open explorer'])
    expect(opened([doc('a'), changes], 'a')).toEqual(['explorer'])
  })
})

it('opens a file asked for elsewhere, or in a new tab, beside Files', () => {
  const views = placeView({ views: [files, doc('a', true)], activeViewId: 'files' }, doc('b'))
  expect(views.map((view) => view.id)).toEqual(['files', 'a', 'b'])
})

it('puts Changes where an older version kept the changes of the same thread, and only once', () => {
  const old: ViewDescriptor = { id: 'old', kind: 'review', taskId: 't', reviewId: 'r1' }
  const at = (views: ViewDescriptor[]) =>
    placeView({ views, activeViewId: 'a' }, changes, { standIns: ['old'] }).map((view) => view.id)
  expect(at([doc('a'), old, shell])).toEqual(['a', 'changes', 'shell'])
  expect(at([doc('a'), old, changes])).toEqual(['a', 'changes'])
})

describe('the Sources tab', () => {
  it('opens once per workspace and shows the same tab when opened again', () => {
    const ws = store()
    openSources(ws, 't')
    ws.openView('t', { kind: 'terminal' })
    openSources(ws, 't')
    expect(kinds(ws)).toEqual(['sources', 'terminal'])
    expect(ws.taskUi.t!.views.find((v) => v.id === ws.taskUi.t!.activeViewId)?.kind).toBe('sources')
  })
})

describe('a layout saved by a newer build', () => {
  it('leaves out the tabs of a kind it does not know and falls back to the thread', () => {
    const saved = {
      views: [
        { kind: 'agent', id: 'chat', sessionId: 's' },
        { kind: 'hologram', id: 'h' },
        { kind: 'sources', id: 'src' },
      ],
      activeViewId: 'h',
    } as unknown as TaskUiState
    expect(withoutUnknownViews(saved)).toEqual({
      views: [
        { kind: 'agent', id: 'chat', sessionId: 's' },
        { kind: 'sources', id: 'src' },
      ],
      activeViewId: 'chat',
    })
    const known = { views: [{ kind: 'sources', id: 'src' }], activeViewId: 'src' } as TaskUiState
    expect(withoutUnknownViews(known)).toBe(known)
  })
})
