import { describe, expect, it } from 'vitest'
import type { TaskUiState } from '@ramu/shared/types'
import { focus, isChangesView, startsInThreads, workspaceToolOf } from '../src/workspace/workspaceModel'

describe('workspace panel', () => {
  it('keeps the saved sidebar values of the separate column', () => {
    for (const saved of ['explorer', 'search', 'scm'] as const) {
      expect(startsInThreads(saved)).toBe(saved)
      expect(workspaceToolOf(saved)).toBe(saved)
    }
    expect(workspaceToolOf('projects')).toBeNull()
  })

  it('counts diffs and reviews as changes, and files as not', () => {
    expect(isChangesView({ kind: 'checkout', id: '1', taskId: 't' })).toBe(true)
    expect(isChangesView({ kind: 'file', id: '2', repoId: 'r', path: 'a.ts' })).toBe(false)
    expect(isChangesView(null)).toBe(false)
  })

  it('shows a terminal as the open tab, keeping the drawer fields an older version saved', () => {
    const state: TaskUiState = {
      views: [{ kind: 'terminal', id: 'shell' }],
      activeViewId: 'file',
      terminalDock: 'right',
    }
    expect(focus(state, state.views[0]!)).toEqual({ ...state, activeViewId: 'shell', activeTerminalId: 'shell' })
  })
})
