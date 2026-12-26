// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { IssueRow } from '@ramu/shared/issues'
import { projectIssue, type IssueHome } from '@ramu/shared/issueStart'
import type { Project } from '@ramu/shared/types'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { IssueNotice } from '../src/chat/IssueNotice'

const calls = vi.hoisted(() => ({ clone: vi.fn(), added: undefined as ((id: string) => void) | undefined }))
vi.mock('../src/git/ExistingCheckout', () => ({ ExistingCheckout: () => 'Use an existing clone' }))
vi.mock('../src/workspace/addProject', () => ({
  useAddProject: (_host: string, { onAdded }: { onAdded: (id: string) => void }) => {
    calls.added = onAdded
    return { busy: false, cloneProject: calls.clone }
  },
}))

const repository = { name: 'example/garden-app', origin: 'github.com' }
const project = { id: 'garden', name: 'garden-app' } as Project
const issue = projectIssue(
  { host: 'mac', projectId: null, issue: { key: 'GAR-4', title: 'Pump' } } as unknown as IssueRow,
  'Fix the pump',
  null,
)
const onPlace = vi.fn()
const onStartThere = vi.fn()
const show = (home: IssueHome<Project>) =>
  render(
    createElement(IssueNotice, {
      issue,
      home,
      hostId: 'mac',
      hostName: (id: string) => (id === 'mac' ? 'MacBook' : 'Studio'),
      onPlace,
      onStartThere,
    }),
  ).container

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

it('says nothing when the repository is here', () => {
  expect(show({ kind: 'here', project }).textContent).toBe('')
})

it('names the host that has it and offers to start there', () => {
  expect(show({ kind: 'elsewhere', host: 'studio', project, repository }).textContent).toContain(
    'example/garden-app is on Studio.',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Start it there' }))
  expect(onStartThere).toHaveBeenCalledWith('studio', 'garden')
})

it('clones a repository no host has only when asked, then works in it', () => {
  const box = show({ kind: 'missing', repository })
  expect(box.textContent).toContain('example/garden-app is not on MacBook.')
  expect(box.textContent).toContain('Use an existing clone')
  expect(calls.clone).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Clone repository' }))
  expect(calls.clone).toHaveBeenCalledWith('example/garden-app', undefined)
  calls.added!('garden')
  expect(onPlace).toHaveBeenCalledWith('garden')
})

it('leaves the choice to the person when the issue names no repository', () => {
  expect(show({ kind: 'unknown' }).textContent).toContain('GAR-4 names no repository.')
  expect(screen.queryByRole('button')).toBeNull()
})
