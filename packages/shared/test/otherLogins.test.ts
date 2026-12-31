import { expect, it } from 'vitest'
import { otherLogins } from '../src/providers/otherLogins'
import type { UsageReading } from '../src/types'

const NOW = new Date(2026, 9, 18, 12, 0).getTime()
const reading = (usedPercent: number, resetsAt: number | null) =>
  ({ provider: 'claude-code', window: 'weekly', usedPercent, resetsAt }) as unknown as UsageReading

it('lists the other logins with their room, those at their limit last, and never waits for a reading', () => {
  const usage: Record<string, { limited: boolean; reading: UsageReading }> = {
    full: { limited: true, reading: reading(100, new Date(2026, 9, 18, 15, 30).getTime()) },
    open: { limited: false, reading: reading(58, null) },
    endless: { limited: true, reading: reading(100, null) },
  }
  const list = (ids: string[], current = 'here') =>
    otherLogins(
      ids,
      current,
      (id) => usage[id] ?? null,
      (id) => id === 'out',
      'en',
      NOW,
    )
  const shown = list(['full', 'here', 'out', 'new', 'endless', 'open'])
  expect(shown.map(({ id, state }) => [id, state])).toEqual([
    ['open', 'room'],
    ['new', 'unknown'],
    ['out', 'signed-out'],
    ['full', 'limited'],
    ['endless', 'limited'],
  ])
  expect(shown.map(({ line }) => line.replace(/\s/g, ' '))).toEqual([
    '42% weekly left',
    'Room not known',
    'Signed out',
    'At its limit until 3:30 PM',
    'At its limit',
  ])
  expect(list(['here'])).toEqual([])
})
