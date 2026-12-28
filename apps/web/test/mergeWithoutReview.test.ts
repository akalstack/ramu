import { createElement, type ComponentProps, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { MergeWait, MissingReview } from '@ramu/shared/types'
import { missingReviewNote, REVIEW_REFUSED } from '@ramu/shared/mergeWait'
import { MergeWaitNotice } from '../src/git/PullRequestMergeWait'
import { MergeBlock, type MergeForm } from '../src/git/PullRequestMerge'

const say = vi.hoisted(
  () =>
    (text: string, values: Record<string, string | number> = {}) =>
      text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? '')),
)
vi.mock('../src/i18n', () => ({ t: say, useLanguage: () => {} }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'h', invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({}), useWorkspace: () => ({}) }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/git/MergeHold', () => ({ MergeHoldActions: () => null, MergeHoldLine: () => null }))
vi.mock('../src/git/ForgeProblemNote', () => ({ ForgeProblemNote: () => null }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/chat/FinishThreadDialog', () => ({ finishThreads: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/Menu', () => ({
  Dialog: ({ children }: { children: ReactNode }) => createElement('div', {}, children),
}))
vi.mock('@/components/chip-menu', () => ({ ChipMenu: () => null }))
vi.mock('@/components/desktop-checkbox', () => ({ Checkbox: () => null }))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ children, disabled }: ComponentProps<'button'>) => createElement('button', { disabled }, children),
}))

const missing: MissingReview = { from: ['noah'], base: 'main', head: 'abc1234' }
let wait: MergeWait
beforeEach(() => {
  wait = {
    id: 'm',
    url: 'u',
    state: 'waiting',
    method: 'squash',
    deleteBranch: true,
    note: missingReviewNote(missing),
    missingReview: missing,
  }
})
const card = () =>
  renderToStaticMarkup(
    createElement(MergeWaitNotice, {
      wait,
      taskId: 't',
      repoId: 'r',
      onChanged: () => {},
      onCancel: async () => {},
      onRetry: async () => {},
    }),
  )
const form = (review: MissingReview) =>
  renderToStaticMarkup(
    createElement(MergeBlock, {
      button: 'default',
      form: {
        options: {},
        blockers: [],
        methods: ['squash'],
        chosen: 'squash',
        missing: review,
      } as unknown as MergeForm,
    }),
  )

it('offers merging without the review beside Cancel merge once only the review is missing', () => {
  const shown = card()
  expect(shown).toContain('Ramu merges once it is reviewed')
  expect(shown).toContain('Waiting for a review from noah.')
  expect(shown).toContain('<button>Cancel merge</button><button>Merge without review</button>')
  wait = { ...wait, missingReview: undefined }
  expect(card()).not.toContain('Merge without review')
})

it('says why instead where the account may not merge past the rules', () => {
  wait = { ...wait, missingReview: { ...missing, required: true, refused: REVIEW_REFUSED.permission } }
  expect(card()).toContain(REVIEW_REFUSED.permission)
  expect(card()).not.toContain('Merge without review')
})

it('offers the same openly among the merge choices', () => {
  expect(form(missing)).toMatch(/Waiting for a review from noah\..*Merge without review/s)
  const refused = form({ ...missing, required: true, refused: REVIEW_REFUSED.gitlab })
  expect(refused).toContain(REVIEW_REFUSED.gitlab)
  expect(refused).not.toContain('Merge without review')
})
