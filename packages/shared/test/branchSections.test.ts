import { expect, it } from 'vitest'
import { branchSections, inOtherWorktree, worktreePlaces } from '../src/branchSections'

const branch = (name: string, patch: { current?: boolean; worktree?: string; otherWorktree?: boolean } = {}) => ({
  name,
  current: false,
  worktree: '',
  ...patch,
})

it('puts the checked-out branch first, then switchable branches, then ones held by other worktrees', () => {
  const list = [
    branch('mobile-question-sheet'),
    branch('main', { worktree: '/code/ramu', otherWorktree: true }),
    branch('main-2', { current: true, worktree: '/wt/main-2/ramu', otherWorktree: false }),
    branch('worktree-agent-a93e', { worktree: '/code/ramu/.claude/worktrees/agent-a93e', otherWorktree: true }),
  ]
  const sections = branchSections(list, 'main-2')
  expect(sections.current?.name).toBe('main-2')
  expect(sections.branches.map((b) => b.name)).toEqual(['mobile-question-sheet'])
  expect(sections.elsewhere.map((b) => b.name)).toEqual(['main', 'worktree-agent-a93e'])
})

it('reads a host without otherWorktree from the worktree path and the current mark', () => {
  expect(inOtherWorktree(branch('a', { worktree: '/other' }))).toBe(true)
  expect(inOtherWorktree(branch('b', { current: true, worktree: '/here' }))).toBe(false)
  expect(inOtherWorktree(branch('c'))).toBe(false)
  expect(branchSections([branch('d')], null).current).toBeNull()
})

it('names worktrees by folder, adding the parent when folder names repeat', () => {
  const places = worktreePlaces(
    ['/code/ramu', '/wt/fix-login/ramu', '/code/ramu/.claude/worktrees/agent-a93e'],
    '/wt/main-2/ramu',
  )
  expect(places.get('/code/ramu')).toBe('code/ramu')
  expect(places.get('/wt/fix-login/ramu')).toBe('fix-login/ramu')
  expect(places.get('/code/ramu/.claude/worktrees/agent-a93e')).toBe('agent-a93e')
  expect(worktreePlaces(['C:\\work\\api']).get('C:\\work\\api')).toBe('api')
})
