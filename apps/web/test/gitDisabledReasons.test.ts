import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { GitStatus } from '@ramu/shared/types'
import { SyncButton } from '../src/git/GitControls'
import { GitInspectorHead } from '../src/sidebar/scm/GitInspectorHead'
import { RepoHeader } from '../src/sidebar/scm/RepoHeader'

vi.mock('../src/i18n', () => ({
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key])),
  useLanguage: () => undefined,
}))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: { pullMode: 'rebase' } }) }))

const status = (patch: Partial<GitStatus>): GitStatus => ({
  branch: 'main',
  detached: false,
  oid: 'abc1234',
  upstream: null,
  ahead: 0,
  behind: 0,
  entries: [],
  remote: true,
  ...patch,
})

const button = (html: string, label: string) => html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0]

it('keeps Publish to GitHub in view before the first commit and says to commit first', () => {
  const html = renderToStaticMarkup(
    createElement(SyncButton, {
      status: status({ oid: null, remote: false }),
      busy: false,
      pullMode: 'rebase',
      onSync: vi.fn(),
      onPublishRepository: vi.fn(),
    }),
  )
  const publish = button(html, 'Publish to GitHub')
  expect(publish).toContain('aria-disabled="true"')
  expect(publish).toContain('title="Commit your changes first, then publish them to GitHub."')
})

it('says why fetch and sync are unavailable in the Git header', () => {
  const head = (patch: Partial<GitStatus>) =>
    renderToStaticMarkup(
      createElement(GitInspectorHead, {
        repoId: 'repo',
        switchableRepos: [],
        status: status(patch),
        busy: false,
        open: true,
        onToggle: vi.fn(),
        onRepo: vi.fn(),
        onFetch: vi.fn(),
        onSync: vi.fn(),
      }),
    )
  const local = head({ remote: false })
  expect(button(local, 'Fetch repository')).toContain('title="Local only. Add a remote to fetch."')
  expect(button(local, 'Sync repository')).toContain('title="Local only. Add a remote to push."')
  expect(button(head({ operation: 'rebase' }), 'Sync repository')).toContain(
    'title="Finish the rebase in progress first"',
  )
  const ready = button(head({ upstream: 'origin/main' }), 'Fetch repository')
  expect(ready).toContain('title="Fetch from remote"')
  expect(ready).not.toContain('aria-disabled')
})

it('shows why changes cannot be stashed on the stash button', () => {
  const html = renderToStaticMarkup(
    createElement(RepoHeader, {
      repoName: 'project',
      collapsed: false,
      entryCount: 1,
      busy: false,
      stashBlocked: 'Resolve the conflicts first',
      onStash: vi.fn(),
      onRefresh: vi.fn(),
      children: null,
    }),
  )
  const stash = button(html, 'Stash all changes')
  expect(stash).toContain('aria-disabled="true"')
  expect(stash).toContain('title="Resolve the conflicts first"')
})
