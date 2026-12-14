import { expect, it } from 'vitest'
import { allRamuMessagesShown, ramuMessageShown, RAMU_MESSAGES_SHOWN } from '../src/chat/ramuMessages'

const ramu = (title: string, extra: object = {}) => ({ kind: 'ramu' as const, title, ...extra })

it('leaves out Ramu’s messages whose news the person sees elsewhere, unless they ask for all of them', () => {
  for (const title of [
    'Merging main conflicts',
    'Fixing a merge conflict with {0} · {1}',
    'Landing: checks failed, sent back to fix',
    'Background commands ended',
    '{0} ran after approval',
  ]) {
    expect(ramuMessageShown(ramu(title), false)).toBe(false)
    expect(ramuMessageShown(ramu(title), true)).toBe(true)
  }
})

it('shows news the person sees nowhere else, a routine’s words always, and an idle compaction never', () => {
  expect(ramuMessageShown(ramu('Failing checks on {0}'), false)).toBe(true)
  expect(ramuMessageShown(ramu('Ramu started this thread'), false)).toBe(true)
  expect(ramuMessageShown(ramu('A title added later'), false)).toBe(true)
  expect(ramuMessageShown(ramu('Merging main conflicts', { routine: { id: 'r', name: 'Daily' } }), false)).toBe(true)
  expect(ramuMessageShown(ramu('Compacted', { compaction: true }), true)).toBe(false)
})

it('reads the device’s choice: only news unless it asked for all', () => {
  expect(allRamuMessagesShown(null)).toBe(false)
  expect(allRamuMessagesShown(RAMU_MESSAGES_SHOWN)).toBe(true)
})
