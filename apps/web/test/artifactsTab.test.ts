// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ openView: vi.fn() }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage() {}, formatLocale: () => 'en' }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ openView: state.openView }) }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/git/openThreadPullRequest', () => ({ openWorkPullRequest() {} }))
vi.mock('../src/git/PullRequestIcon', () => ({}))
vi.mock('../src/routines/RoutineBeside', () => ({}))
import { OutputsTab } from '../src/workspace/WorkTabs'

afterEach(cleanup)

const page = (id: string) => ({ id, title: `Page ${id}`, icon: '📦', sessionId: 's', changedAt: 1 }) as never

it('lists the artifacts alone and opens one beside the thread', () => {
  render(createElement(OutputsTab, { taskId: 't', artifacts: [page('2'), page('1')] }))
  expect(screen.getByRole('group', { name: 'Artifacts' })).toBeTruthy()
  expect(screen.getAllByRole('button').map((row) => row.title)).toEqual(['Page 2', 'Page 1'])
  fireEvent.click(screen.getByRole('button', { name: /Page 1/ }))
  expect(state.openView).toHaveBeenCalledWith('t', { kind: 'artifact', artifactId: '1', title: 'Page 1' })
})

it('says so when a tab kept open has no artifacts', () => {
  render(createElement(OutputsTab, { taskId: 't', artifacts: [] }))
  expect(screen.getByText('No artifacts yet')).toBeTruthy()
})
