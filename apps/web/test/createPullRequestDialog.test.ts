// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { PullRequestCreation } from '@ramu/shared/types'
import { CreatePullRequestDialog } from '../src/sidebar/scm/CreatePullRequestDialog'

const state = vi.hoisted(() => ({
  creations: [] as PullRequestCreation[],
  start: vi.fn(),
  follow: vi.fn(),
}))
const draft = { title: 'From commits', body: 'Body', base: 'main', branch: null, issue: null, head: 'a'.repeat(40) }

vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage() {} }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({
    id: 'local',
    invoke: (method: string, ...args: unknown[]) => {
      if (method === 'forge.pullRequestDraft') return Promise.resolve({ ...draft, from: 'search' })
      if (method === 'forge.pullRequestCreations') return Promise.resolve(state.creations)
      if (method === 'forge.startPullRequest') return state.start(...args)
      return Promise.reject(new Error(method))
    },
  }),
}))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on: () => () => {} }) }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: (error: unknown) => String((error as Error).message) }))
vi.mock('../src/git/pullRequestCreations', () => ({ followCreation: state.follow }))
vi.mock('../src/git/CreatePullRequestHost', () => ({ openCreatePullRequest: vi.fn() }))
vi.mock('../src/git/PullRequestPickers', () => ({
  NewPullRequestPicks: ({ value }: { value: { reviewers: string[] } }) =>
    createElement('p', null, `Reviewers: ${value.reviewers.join()}`),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/Menu', () => ({
  Dialog: ({
    children,
    error,
    confirmLabel,
    confirmDisabled,
    onConfirm,
  }: {
    children: ReactNode
    error: string | null
    confirmLabel: string
    confirmDisabled: boolean
    onConfirm(): void
  }) =>
    createElement(
      'div',
      null,
      children,
      error,
      createElement('button', { disabled: confirmDisabled, onClick: onConfirm }, confirmLabel),
    ),
}))

const done = vi.fn()
const open = () => render(createElement(CreatePullRequestDialog, { taskId: 't', repoId: 'r', onDone: done }))
const title = () => screen.findByLabelText<HTMLInputElement>('Title')

beforeEach(() => {
  vi.clearAllMocks()
  state.creations = []
  state.start.mockResolvedValue({ id: 'c1' })
})
afterEach(cleanup)

it('closes as soon as the host has taken it, pinned to what the draft showed', async () => {
  open()
  await title()
  fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }))
  await waitFor(() => expect(done).toHaveBeenCalledWith(true))
  expect(state.start).toHaveBeenCalledWith('t', 'r', {
    title: 'From commits',
    body: 'Body',
    base: 'main',
    draft: false,
    head: draft.head,
    from: 'search',
  })
  expect(state.follow).toHaveBeenCalledWith('c1', 'local', expect.any(Function), expect.any(Function))
})

it('stays with its words when the host refuses at once', async () => {
  state.start.mockRejectedValue(new Error('main cannot open a pull request into itself.'))
  open()
  fireEvent.change(await title(), { target: { value: 'Mine' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create pull request' }))
  await screen.findByText(/into itself/)
  expect((await title()).value).toBe('Mine')
  expect(done).not.toHaveBeenCalled()
})

it('opens with everything typed for a try that failed', async () => {
  state.creations = [
    {
      id: 'c0',
      taskId: 't',
      repoId: 'r',
      state: 'failed',
      step: 'publishing',
      startedAt: 1,
      input: { title: 'Typed', body: 'Long words', base: 'main', draft: true, reviewers: ['ana'] },
    },
  ]
  open()
  expect((await title()).value).toBe('Typed')
  expect(screen.getByLabelText<HTMLTextAreaElement>('Description').value).toBe('Long words')
  expect(screen.getByText('Reviewers: ana')).toBeTruthy()
  expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('true')
})
