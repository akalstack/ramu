// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

const openView = vi.hoisted(() => vi.fn())
vi.mock('../src/ipc', () => ({ bridge: {}, invoke: vi.fn(), ramu: {} }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'h', invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    // Just created: the thread is not linked to it yet.
    task: () => ({ id: 't' }),
    bindings: { t: [{ repoId: 'r', setupState: 'ready' }] },
    openView,
  }),
}))
vi.mock('../src/git/PullRequestsPage', () => ({ showPullRequest: vi.fn() }))
vi.mock('../src/git/CreatePullRequestHost', () => ({ openCreatePullRequest: vi.fn() }))

const { PullRequestCreationRow } = await import('../src/git/PullRequestCreationRow')

afterEach(cleanup)

it('opens the pull request it just created as a tab of the thread', () => {
  render(
    createElement(PullRequestCreationRow, {
      creation: {
        id: 'c',
        taskId: 't',
        repoId: 'r',
        input: { title: 'Add search' } as never,
        state: 'done',
        step: 'opening',
        startedAt: 0,
        url: 'https://github.com/acme/web/pull/7',
        number: 7,
      },
    }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Open pull request' }))
  expect(openView).toHaveBeenCalledWith('t', {
    kind: 'pull-request',
    repoId: 'r',
    url: 'https://github.com/acme/web/pull/7',
    number: 7,
    title: 'Add search',
  })
})
