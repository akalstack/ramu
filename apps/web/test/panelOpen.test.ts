import { describe, expect, it } from 'vitest'
import type { TaskUiState } from '@ramu/shared/types'
import { openFiles, openSourceControl } from '../src/workspace/panelOpen'
import { focus, panelTabs, viewKey, withToolView, type ViewInput } from '../src/workspace/workspaceModel'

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
    openFiles(ws, 't')
    expect(kinds(ws)).toEqual(['terminal', 'explorer'])
    expect(ws.taskUi.t!.views.find((v) => v.id === ws.taskUi.t!.activeViewId)?.kind).toBe('explorer')
  })

  it('keeps the Explorer tab when a terminal opens after it', () => {
    const ws = store()
    openFiles(ws, 't')
    ws.openView('t', { kind: 'terminal' })
    expect(kinds(ws)).toEqual(['explorer', 'terminal'])
  })

  it('has one Explorer and one Source control tab, and opening again shows the existing one', () => {
    const ws = store()
    openFiles(ws, 't')
    openSourceControl(ws, 't')
    ws.openView('t', { kind: 'terminal' })
    openFiles(ws, 't')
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
