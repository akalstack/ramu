import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { GitStatus, RepositoryBinding } from '@ramu/shared/types'
import { FileProblem } from '../src/views/FileProblem'

const git = vi.hoisted(() => ({ status: undefined as GitStatus | undefined }))
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: git.status }) }))
vi.mock('../src/ipc', () => ({ copyText: vi.fn() }))
vi.mock('../src/i18n', async () => {
  const { translate } = await import('@ramu/shared/i18n')
  return { t: (text: string, values?: Record<string, string>) => translate('en', text, values) }
})
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ openView: vi.fn(), closeView: vi.fn(), setSidebar: vi.fn() }),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', invoke: vi.fn() }),
  useHostConnection: () => ({ offline: false, connecting: false, name: 'Studio' }),
}))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => false }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/git/repositoryQueryKey', () => ({ repositoryQueryKey: () => ['git.status'] }))

const binding = { repoId: 'repo', repoName: 'ramu', cwd: '/Volumes/Drive/ramu' } as RepositoryBinding
const deleted = new Error("ENOENT: no such file or directory, stat '/Volumes/Drive/ramu/apps/site/public/wordmark.svg'")

const render = (error: unknown) =>
  renderToStaticMarkup(
    createElement(FileProblem, {
      error,
      taskId: 'task',
      viewId: 'view',
      binding,
      path: 'apps/site/public/wordmark.svg',
      onRetry: () => {},
    }),
  )

it('says a deleted file was deleted, names only the file and offers its change, a restore and Close tab', () => {
  git.status = {
    branch: 'main',
    detached: false,
    oid: 'abc',
    upstream: null,
    ahead: 0,
    behind: 0,
    entries: [{ path: 'apps/site/public/wordmark.svg', staged: null, unstaged: 'deleted' }],
  }
  const html = render(deleted)
  expect(html).toContain('This file was deleted')
  expect(html).toContain('wordmark.svg')
  expect(html).toContain('View the change')
  expect(html).toContain('Restore')
  expect(html).toContain('Close tab')
  expect(html).not.toContain('ENOENT')
  expect(html).not.toContain('/Volumes/Drive')
})

it('offers only Close tab for a deleted file Git does not know', () => {
  git.status = undefined
  const html = render(deleted)
  expect(html).toContain('This file was deleted')
  expect(html).not.toContain('View the change')
  expect(html).not.toContain('Restore')
  expect(html).toContain('Close tab')
})

it('names the host it cannot reach and offers Retry', () => {
  const html = render(Object.assign(new Error('Connection lost before the host answered'), { notSent: true }))
  expect(html).toContain('Can’t reach Studio')
  expect(html).toContain('Retry')
})

it('keeps an unfamiliar error behind Details', () => {
  const html = render(new Error('EMFILE: too many open files'))
  expect(html).toContain('This file couldn’t be opened')
  expect(html).toContain('Details')
  expect(html).not.toContain('EMFILE')
})
