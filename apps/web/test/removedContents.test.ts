import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ReviewBranchState } from '@ramu/shared/types'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string> = {}) => text.replace(/\{(\d)\}/g, (_, key: string) => values[key]!),
}))
const { RemovedContents } = await import('../src/changes/RemovedContents')

const branch: ReviewBranchState = {
  repoId: 'r',
  repoName: 'app',
  currentBranch: 'main',
  targetBranch: 'main',
  recordedBranch: 'feature',
}
const render = (branches: ReviewBranchState[], loading = false) =>
  renderToStaticMarkup(createElement(RemovedContents, { branches, loading, onOpenCommit: () => {} }))

it('says the contents are gone and offers the commit the run ended on', () => {
  const html = render([{ ...branch, recordedCommit: 'abcdef0123456789abcdef0123456789abcdef01' }])
  expect(html).toContain('File contents no longer kept')
  expect(html).toContain('Open commit abcdef01')
})

it('names each repository when several commits are offered', () => {
  const html = render([
    { ...branch, recordedCommit: 'a'.repeat(40) },
    { ...branch, repoId: 's', repoName: 'site', recordedCommit: 'b'.repeat(40) },
  ])
  expect(html).toContain('Open app commit aaaaaaaa')
  expect(html).toContain('Open site commit bbbbbbbb')
})

it('says when the commit is gone, and waits for the branches before saying so', () => {
  expect(render([branch])).toContain('The commit this run ended on is no longer in the repository.')
  const loading = render([branch], true)
  expect(loading).toContain('File contents no longer kept')
  expect(loading).not.toContain('no longer in the repository')
})
