import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { WorktreeWorkspace } from '@ramu/shared/types'
import { WorktreePlace, worktreeTitle } from '../src/workspace/WorktreePlace'

vi.mock('../src/i18n', () => ({ t: (text: string) => text }))

const worktree: WorktreeWorkspace = {
  id: 'w',
  projectId: 'p',
  name: 'Fix the cart',
  createdAt: 1,
  branch: 'ramu/fix-the-cart',
  path: '/Users/ana/.ramu/worktrees/shop/fix-the-cart/shop',
  folder: 'fix-the-cart',
}
const text = (value: WorktreeWorkspace) =>
  renderToStaticMarkup(createElement(WorktreePlace, { worktree: value })).replace(/<[^>]+>/g, '')

it('shows where a worktree is rather than the branch that repeats its name', () => {
  expect(text(worktree)).toBe('~/.ramu/worktrees/shop/fix-the-cart/shop')
  expect(worktreeTitle(worktree)).toBe(`Fix the cart\n${worktree.path}\nramu/fix-the-cart`)
})

it('adds a branch the person named, and says when there is none', () => {
  expect(text({ ...worktree, branch: 'SHOP-12' })).toContain('SHOP-12')
  expect(text({ ...worktree, detached: true })).toContain('Detached HEAD')
})

it('shows the branch alone for a host that does not say the path', () => {
  expect(text({ ...worktree, path: undefined, folder: undefined })).toBe('ramu/fix-the-cart')
})
