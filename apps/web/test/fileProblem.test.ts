import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { GitStatus, RepositoryBinding } from '@ramu/shared/types'
import { FileProblem } from '../src/views/FileProblem'

const git = vi.hoisted(() => ({ status: undefined as GitStatus | undefined }))
const host = vi.hoisted(() => ({ id: 'local', isLocal: true }))
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => ({
    data: queryKey[0] === 'file-info' ? { size: 3 * 1024 ** 3 } : git.status,
  }),
}))
vi.mock('../src/ipc', () => ({ copyText: vi.fn() }))
vi.mock('../src/sidebar/explorer/download', () => ({ downloadToThisComputer: vi.fn() }))
vi.mock('../src/chat/ViewerDialog', () => ({ ViewerAction: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/i18n', async () => {
  const { translate } = await import('@ramu/shared/i18n')
  return { t: (text: string, values?: Record<string, string>) => translate('en', text, values) }
})
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ openView: vi.fn(), closeView: vi.fn(), setSidebar: vi.fn() }),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ ...host, invoke: vi.fn() }),
  useHostConnection: () => ({ offline: false, connecting: false, name: 'Studio' }),
}))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => false }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/git/repositoryQueryKey', () => ({ repositoryQueryKey: () => ['git.status'] }))

const binding = { repoId: 'repo', repoName: 'ramu', cwd: '/Volumes/Drive/ramu' } as RepositoryBinding
const deleted = new Error("ENOENT: no such file or directory, stat '/Volumes/Drive/ramu/apps/site/public/wordmark.svg'")

const render = (error: unknown, path = 'apps/site/public/wordmark.svg') =>
  renderToStaticMarkup(
    createElement(FileProblem, {
      error,
      taskId: 'task',
      viewId: 'view',
      binding,
      path,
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

const large = new Error('Files larger than 100 MB cannot be previewed.')

it('says what a file it cannot show is, and opens it in its own app on this computer', () => {
  Object.assign(host, { id: 'local', isLocal: true })
  const html = render(large, 'out/backup.zip')
  expect(html).toContain('This file can’t be shown here')
  expect(html).toContain('backup.zip')
  expect(html).toMatch(/ZIP · 3 GB/)
  expect(html).toContain('It’s too large to open in Ramu.')
  expect(html).toContain('Open in default app')
  expect(html).toMatch(/Reveal in Finder|Reveal in File Explorer|Show in folder/)
  for (const gone of ['Close tab', 'Download', 'on Studio', 'on the host']) expect(html).not.toContain(gone)
})

it('only shows a program or an installer in its folder', () => {
  Object.assign(host, { id: 'local', isLocal: true })
  expect(render(large, 'out/Setup.exe')).not.toContain('Open in default app')
  expect(render(large, 'out/Setup.exe')).toMatch(/Reveal in Finder|Reveal in File Explorer|Show in folder/)
})

it('downloads a file of another host, never offering an app on a computer the person is not at', () => {
  Object.assign(host, { id: 'studio', isLocal: false })
  const html = render(large, 'out/backup.zip')
  expect(html).toContain('ZIP · 3 GB · on Studio')
  expect(html).toContain('Download')
  expect(html).not.toMatch(/Open in default app|Reveal in|Show in folder/)
})

it('offers another app instead of Retry for a file an older host could not send', () => {
  Object.assign(host, { id: 'local', isLocal: true })
  const html = render(new Error('The answer was too large to send (18 MB).'), 'clip.mp4')
  expect(html).toContain('This file can’t be shown here')
  expect(html).toContain('Open in default app')
  expect(html).not.toContain('Retry')
})

it('offers another app beside an unfamiliar failure, and Retry only when it can help', () => {
  Object.assign(host, { id: 'local', isLocal: true })
  const refused = render(new Error('Unsupported file format.'), 'clip.mp4')
  expect(refused).toContain('This file couldn’t be opened')
  expect(refused).toContain('Open in default app')
  expect(refused).not.toContain('Retry')
  expect(render(new Error('EMFILE: too many open files'), 'clip.mp4')).toContain('Retry')
  Object.assign(host, { id: 'studio', isLocal: false })
  expect(render(new Error('Unsupported file format.'), 'clip.mp4')).toContain('Download')
})
