import { createElement, type ComponentProps, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { MergeWait, MissingReview } from '@ramu/shared/types'
import { mergeLaterChoice, mergesLater, missingReviewNote, REVIEW_REFUSED } from '@ramu/shared/mergeWait'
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
const form = (review: MissingReview, over: Partial<MergeForm> = {}) =>
  renderToStaticMarkup(
    createElement(MergeBlock, {
      button: 'default',
      form: {
        options: {},
        blockers: [],
        methods: ['squash'],
        chosen: 'squash',
        missing: review,
        ...over,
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

it('leaves one button on a page that already says who is waited for', () => {
  const page = form(missing, { waitSaidAbove: true })
  expect(page).not.toContain('Waiting for a review')
  expect(page.match(/<button/g)).toHaveLength(1)
  expect(page).toContain('Merge without review')
  // Chosen to wait: the same button leaves the merge to happen by itself.
  const later = form(missing, { waitSaidAbove: true, later: true, whenChecksPass: true, laterChoice: 'x' })
  expect(later).toContain('Merge when ready')
  expect(later).not.toContain('Merge without review')
  const refused = form({ ...missing, required: true, refused: REVIEW_REFUSED.gitlab }, { waitSaidAbove: true })
  expect(refused).toContain(REVIEW_REFUSED.gitlab)
  expect(refused).not.toContain('Merge without review')
})

it('names the checks only while they run or have not started', () => {
  const choice = (checks: 'success' | 'failure' | 'pending' | null, offer: 'now' | 'when-ready' = 'now') =>
    mergeLaterChoice({ checks, offer, missing: undefined })
  expect([choice('pending'), choice(null)]).toEqual(['Merge once checks pass', 'Merge once checks pass'])
  expect([choice('success'), choice('failure')]).toEqual([null, null])
  expect(choice('success', 'when-ready')).toBe('Merge once it can')
  expect(mergeLaterChoice({ checks: 'success', offer: 'now', missing })).toBe('Merge once it is reviewed')
  // A review the rules want is waited for; one only asked for is the person's to skip.
  expect(mergesLater({ offer: 'when-ready', missing })).toBe(false)
  expect(mergesLater({ offer: 'when-ready', missing: { ...missing, required: true } })).toBe(true)
})
