// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { GitStatus } from '@ramu/shared/types'

const branch = vi.hoisted(() => ({ canCreate: true, creation: null as { state: string } | null, refetch: vi.fn() }))
const open = vi.hoisted(() => vi.fn(async () => true))
vi.mock('../src/sidebar/scm/useBranchPullRequest', () => ({
  useBranchPullRequest: () => ({ ...branch, pr: null, query: { refetch: branch.refetch } }),
}))
vi.mock('../src/git/CreatePullRequestHost', () => ({ openCreatePullRequest: open }))

import { CreatePullRequestButton } from '../src/sidebar/scm/CreatePullRequestButton'

afterEach(() => {
  cleanup()
  branch.canCreate = true
  branch.creation = null
})
const show = (iconOnly = false) =>
  render(
    createElement(CreatePullRequestButton, {
      taskId: 'task',
      repoId: 'repo',
      status: { branch: 'feat/a', remote: true } as unknown as GitStatus,
      busy: false,
      iconOnly,
    }),
  )
const button = () => screen.queryByRole('button', { name: 'Create pull request' })

it('opens the pull request dialog for this repository, by its icon alone where room is short', async () => {
  show(true)
  expect(button()!.textContent).toBe('')
  fireEvent.click(button()!)
  expect(open).toHaveBeenCalledWith('task', 'repo')
  await vi.waitFor(() => expect(branch.refetch).toHaveBeenCalled())
})

it('leaves while the branch has a pull request or one is under way', () => {
  branch.canCreate = false
  show()
  expect(button()).toBeNull()
  cleanup()
  branch.canCreate = true
  branch.creation = { state: 'running' }
  show()
  expect(button()).toBeNull()
})
