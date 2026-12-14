import { expect, it } from 'vitest'
import { ramuMessageShown } from '../src/chat/ramuMessages'

const ramu = (title: string, extra: object = {}) => ({ kind: 'ramu' as const, title, ...extra })

it('leaves out Ramu’s messages whose news the person sees elsewhere', () => {
  for (const title of ['Background commands ended', '{0} ran after approval'])
    expect(ramuMessageShown(ramu(title))).toBe(false)
})

it('shows news the person sees nowhere else, a routine’s words always, and an idle compaction never', () => {
  expect(ramuMessageShown(ramu('Failing checks on {0}'))).toBe(true)
  expect(ramuMessageShown(ramu('Ramu started this thread'))).toBe(true)
  expect(ramuMessageShown(ramu('A title added later'))).toBe(true)
  expect(ramuMessageShown(ramu('Background commands ended', { routine: { id: 'r', name: 'Daily' } }))).toBe(true)
  expect(ramuMessageShown(ramu('Compacted', { compaction: true }))).toBe(false)
})
