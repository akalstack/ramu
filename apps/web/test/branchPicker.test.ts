import { expect, it, vi } from 'vitest'
import type { GitBranchInfo } from '@ramu/shared/types'
import { filterComboboxOptions } from '../src/components/combobox-options'
import { branchOptions } from '../src/git/GitControls'

vi.mock('../src/i18n', () => ({
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key])),
  useLanguage: () => undefined,
}))

const branch = (name: string, patch: Partial<GitBranchInfo> = {}): GitBranchInfo => ({
  name,
  current: false,
  upstream: '',
  worktree: '',
  ...patch,
})
const cwd = '/wt/main-2/ramu'
const branches = [
  branch('mobile-question-sheet'),
  branch('worktree-agent-a93e26e0e2c4f1b7d9aa', {
    worktree: '/code/ramu/.claude/worktrees/agent-a93e',
    otherWorktree: true,
  }),
  branch('main-2', { current: true, worktree: cwd, otherWorktree: false }),
  // A host that predates otherWorktree only names the folder.
  branch('main', { worktree: '/code/ramu' }),
]
const shown = (query: string) =>
  filterComboboxOptions(branchOptions(branches, 'main-2', cwd), query, { keep: 'main-2' }).groups.map((group) => [
    group.name,
    group.options.map((option) => option.value),
  ])

it('lists the current branch first, then branches to switch to, then those in other worktrees', () => {
  expect(shown('')).toEqual([
    [null, ['main-2']],
    ['Branches', ['mobile-question-sheet']],
    ['In other worktrees', ['worktree-agent-a93e26e0e2c4f1b7d9aa', 'main']],
  ])
})

it('shows where another worktree holds a branch and keeps it from being chosen', () => {
  const options = branchOptions(branches, 'main-2', cwd)
  const agent = options.find((option) => option.value.startsWith('worktree-agent'))!
  expect(agent).toMatchObject({
    disabled: true,
    detail: 'Checked out in agent-a93e',
    ariaLabel: 'worktree-agent-a93e26e0e2c4f1b7d9aa, Checked out in agent-a93e',
  })
  expect(agent.title).toContain('Checked out in /code/ramu/.claude/worktrees/agent-a93e. Open that worktree')
  // The whole name: the picker grows to fit it, so branches that differ only in the middle stay apart.
  expect(agent.label).toBe('worktree-agent-a93e26e0e2c4f1b7d9aa')
  expect(options.find((option) => option.value === 'main')).toMatchObject({
    disabled: true,
    detail: 'Checked out in code/ramu',
  })
  expect(options.filter((option) => option.disabled).map((option) => option.value)).toEqual([
    'worktree-agent-a93e26e0e2c4f1b7d9aa',
    'main',
  ])
})

it('searches both sections by the full branch name', () => {
  expect(shown('d9aa')).toEqual([['In other worktrees', ['worktree-agent-a93e26e0e2c4f1b7d9aa']]])
  expect(shown('question')).toEqual([['Branches', ['mobile-question-sheet']]])
})
