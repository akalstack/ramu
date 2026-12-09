import { describe, expect, it } from 'vitest'
import { AUTO_PROJECT, NO_PROJECT, type WorkspaceUiState } from '@ramu/shared/types'
import {
  activateWorkspaceContext,
  activeAfterRefresh,
  worktreeMatches,
  composesOnHome,
  projectCtx,
  savedSidebar,
  startsInThreads,
  worktreeCtx,
} from '../src/workspace/workspaceModel'

const state = (sidebar: WorkspaceUiState['sidebar']): WorkspaceUiState => ({
  openTaskIds: [projectCtx('project'), 'chat', worktreeCtx('isolated')],
  activeTaskId: 'chat',
  sidebar,
  collapsed: ['project:other'],
  hiddenRight: { tool: 'explorer', workspace: true },
})

it.each(['routines', 'work', 'pulls', 'usage', 'customize'] as const)(
  'opens projects, chats and worktrees after visiting %s, including an already-selected chat',
  (page) => {
    for (const destination of [projectCtx('project'), 'chat', 'another-chat', worktreeCtx('isolated')]) {
      const before = state(page)
      const after = activateWorkspaceContext(before, destination)
      expect(after.activeTaskId).toBe(destination)
      expect(after.sidebar).toBe('projects')
      expect(after.openTaskIds).toBe(before.openTaskIds)
      expect(after.collapsed).toBe(before.collapsed)
      expect(after.hiddenRight).toBe(before.hiddenRight)
      expect(before.sidebar).toBe(page)
    }
  },
)

it.each(['needs-you'] as const)('shows a thread opened from %s in that section itself', (page) => {
  for (const destination of [projectCtx('project'), 'chat', 'another-chat']) {
    const after = activateWorkspaceContext(state(page), destination)
    expect(after.activeTaskId).toBe(destination)
    expect(after.sidebar).toBe(page)
  }
})

it('returns to content after consecutive Needs you and Routines visits', () => {
  let current = state('needs-you')
  current = activateWorkspaceContext(current, projectCtx('project'))
  expect(current.sidebar).toBe('needs-you')
  current = { ...current, sidebar: 'routines' }
  current = activateWorkspaceContext(current, 'chat')
  expect(current.sidebar).toBe('projects')
  expect(current.activeTaskId).toBe('chat')
})

it.each(['projects', 'explorer', 'search', 'scm'] as const)(
  'preserves the %s workspace tool when switching content',
  (sidebar) => {
    expect(activateWorkspaceContext(state(sidebar), 'another-chat').sidebar).toBe(sidebar)
  },
)

it('keeps Auto and No project drafts on Home, and opens a pane only for a real project', () => {
  expect(composesOnHome(AUTO_PROJECT)).toBe(true)
  expect(composesOnHome(NO_PROJECT)).toBe(true)
  expect(composesOnHome('project')).toBe(false)
})

it('starts in Threads on its list, keeping a workspace tool that was open', () => {
  for (const tool of ['explorer', 'search', 'scm'] as const) expect(startsInThreads(tool)).toBe(tool)
  for (const page of ['needs-you', 'pulls', 'usage', 'work', 'projects'] as const)
    expect(startsInThreads(page)).toBe('projects')
})

describe('the thread in the center after the lists reload', () => {
  const known = new Set(['a', 'b'])
  it('keeps no thread when none was open', () => {
    expect(activeAfterRefresh(null, ['a', 'b'], known)).toBeNull()
  })
  it('keeps a thread that still exists', () => {
    expect(activeAfterRefresh('a', ['a', 'b'], known)).toBe('a')
  })
  it('hands a thread that is gone over to the last open tab, or to none', () => {
    expect(activeAfterRefresh('gone', ['a', 'b'], known)).toBe('b')
    expect(activeAfterRefresh('gone', [], known)).toBeNull()
  })
})

describe('searching worktrees', () => {
  const worktree = { name: 'Fix quote popup', branch: 'ramu/quote-popup' }
  it('matches the name or the branch, in any case', () => {
    expect(worktreeMatches(worktree, 'QUOTE')).toBe(true)
    expect(worktreeMatches(worktree, 'ramu/quote')).toBe(true)
    expect(worktreeMatches(worktree, 'billing')).toBe(false)
    expect(worktreeMatches({ name: 'No branch yet' }, 'ramu/')).toBe(false)
  })
})

it("opens a layout saved on Ramu's chat on Threads, and every other saved section as it was", () => {
  expect(savedSidebar('ramu' as WorkspaceUiState['sidebar'])).toBe('projects')
  for (const sidebar of ['needs-you', 'pulls', 'explorer', 'work'] as const) expect(savedSidebar(sidebar)).toBe(sidebar)
})
