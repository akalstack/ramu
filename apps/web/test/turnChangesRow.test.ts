import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ChangeReview } from '@ramu/shared/types'

vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
  formatCount: String,
  useLanguage: () => 'en',
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ dirty: {} }) }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: async () => null }) }))
// The diff the Undo dialog shows brings the whole settings tree with it.
vi.mock('../src/git/ReviewDiff', () => ({ ReviewDiff: () => null }))
vi.mock('../src/git/reviews', () => ({ openReview() {} }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
const { TurnChanges } = await import('../src/changes/SessionChanges')

const review = (paths: string[], undone = false): ChangeReview =>
  ({
    id: 'r',
    taskId: 't',
    sessionId: 's',
    createdAt: 1,
    state: 'ready',
    comments: [],
    undoFileIds: undone ? paths : [],
    files: paths.map((path) => ({
      id: path,
      repoId: 'web',
      repoName: 'web',
      path,
      status: 'modified',
      binary: false,
      addedLines: 4,
      removedLines: 1,
    })),
  }) as unknown as ChangeReview
const draw = (one: ChangeReview) => renderToStaticMarkup(createElement(TurnChanges, { reviews: [one] }))

it('shows what a turn changed as one row with Undo and View changes, its files folded', () => {
  const html = draw(review(['src/a.ts', 'src/b.ts']))
  expect(html).toContain('Edited 2 files')
  expect(html).toContain('aria-expanded="false"')
  expect(html).toContain('Undo')
  expect(html).toContain('View changes')
  expect(html).not.toContain('src/b.ts')
})

it('names a lone file on the row, with nothing to open', () => {
  const html = draw(review(['src/a.ts']))
  expect(html).toContain('Edited a.ts')
  expect(html).not.toContain('aria-expanded="')
})

it('says when the changes were undone, and settles the row', () => {
  const html = draw(review(['src/a.ts'], true))
  expect(html).toContain('Changes undone')
  expect(html).not.toContain('data-ongoing')
})
