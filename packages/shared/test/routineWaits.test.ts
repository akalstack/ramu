import { describe, expect, it } from 'vitest'
import { isWait, waitDay, waitDeadline, waitDeadlineProblem, waitLabel } from '@ramu/shared/routineWaits'
import { english, type Say } from '@ramu/shared/timingWords'
import { translate } from '@ramu/shared/i18n'

const NOW = Date.parse('2026-12-10T03:00:00Z')
const DAY = 24 * 60 * 60_000

describe('a wait deadline', () => {
  it('defaults to seven days when none is named', () => {
    expect(waitDeadline(undefined, NOW)).toBe(NOW + 7 * DAY)
    expect(waitDeadline('  ', NOW)).toBe(NOW + 7 * DAY)
  })

  it('reads a span, with or without "in"', () => {
    expect(waitDeadline('in 3 days', NOW)).toBe(NOW + 3 * DAY)
    expect(waitDeadline('2 weeks', NOW)).toBe(NOW + 14 * DAY)
    expect(waitDeadline('In 12 Hours', NOW)).toBe(NOW + 12 * 60 * 60_000)
    expect(waitDeadline('in 90 mins', NOW)).toBe(NOW + 90 * 60_000)
  })

  it('reads an ISO time only with its offset', () => {
    expect(waitDeadline('2026-12-12T17:00:00+07:00', NOW)).toBe(Date.parse('2026-12-12T10:00:00Z'))
    expect(waitDeadline('2026-12-12T10:00:00.000Z', NOW)).toBe(Date.parse('2026-12-12T10:00:00Z'))
    expect(waitDeadline('2026-12-12T17:00', NOW)).toBeNull()
    expect(waitDeadline('Friday', NOW)).toBeNull()
    expect(waitDeadline('in a while', NOW)).toBeNull()
  })

  it('must be ahead and within 90 days', () => {
    expect(waitDeadlineProblem(NOW, NOW)).toContain('future')
    expect(waitDeadlineProblem(NOW - 1, NOW)).toContain('future')
    expect(waitDeadlineProblem(NOW + 90 * DAY, NOW)).toBeNull()
    expect(waitDeadlineProblem(NOW + 90 * DAY + 1, NOW)).toContain('90 days')
  })
})

describe('the wait label', () => {
  const routine = { by: '2026-12-12T17:00:00.000+07:00', timezone: 'Asia/Jakarta' }

  it('says the deadline day in the routine’s timezone', () => {
    expect(waitLabel(routine, english, 'en-US', NOW)).toBe('Waiting once · until Sat 12 Dec')
    // Just after midnight in Jakarta is the 13th there, while it is still the 12th in UTC.
    expect(waitDay(Date.parse('2026-12-12T17:30:00Z'), 'Asia/Jakarta', 'en-US')).toBe('Sun 13 Dec')
    expect(waitDay(Date.parse('2026-12-12T17:30:00Z'), 'UTC', 'en-US')).toBe('Sat 12 Dec')
  })

  it('says only the time when the deadline is today', () => {
    expect(waitLabel({ ...routine, by: '2026-12-10T17:00:00.000+07:00' }, english, 'en-US', NOW)).toBe(
      'Waiting once · until 17:00',
    )
  })

  it('reads in Indonesian', () => {
    const say: Say = (text, values) => translate('id', text, values)
    expect(waitLabel(routine, say, 'id-ID', NOW)).toMatch(/^Menunggu sekali · sampai Sab 12 Des/)
  })

  it('falls back to the words alone without a deadline', () => {
    expect(waitLabel({ timezone: 'UTC' }, english, 'en-US', NOW)).toBe('Waiting once')
    expect(isWait({ once: true })).toBe(true)
    expect(isWait({})).toBe(false)
  })
})
