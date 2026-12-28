// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Project } from '@ramu/shared/types'

const state = vi.hoisted(() => ({ projects: [] as unknown[] }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ projects: state.projects }) }))
vi.mock('../src/workspace/WorktreeManager', () => ({
  WorktreeManager: ({ project, onClose }: { project: Project; onClose: () => void }) =>
    createElement('button', { onClick: onClose }, project.name),
}))
import { openWorktreeManager, WorktreeManagerHost } from '../src/workspace/WorktreeManagerHost'

afterEach(cleanup)

it('lists a repository’s worktrees until closed, even once the repository itself is gone', () => {
  const garden = { id: 'garden', name: 'garden' } as Project
  state.projects = [{ ...garden, name: 'Garden renamed' }]
  const view = render(createElement(WorktreeManagerHost))
  expect(screen.queryByRole('button')).toBeNull()
  act(() => void openWorktreeManager(garden))
  expect(screen.getByRole('button').textContent).toBe('Garden renamed')
  state.projects = []
  view.rerender(createElement(WorktreeManagerHost))
  act(() => screen.getByRole('button').click())
  expect(screen.queryByRole('button')).toBeNull()
})
