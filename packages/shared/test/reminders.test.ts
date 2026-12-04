import { describe, expect, it } from 'vitest'
import { routineReminder, snoozeUntil } from '../src/reminders'
import type { NeedsYouNotice } from '../src/chat/notices'

const notice = (id: string, extra: Partial<NeedsYouNotice> = {}): NeedsYouNotice => ({
  id,
  taskId: '',
  sessionId: '',
  kind: 'reminder',
  scheduleId: 's1',
  title: 'Water the plants',
  body: '',
  at: 0,
  ...extra,
})

describe('reminders', () => {
  it('offers Done and Snooze only on a routine’s own reminder', () => {
    expect(routineReminder(notice('reminder:s1'))).toBe(true)
    expect(routineReminder(notice('routine-paused:s1'))).toBe(false)
    expect(routineReminder(notice('reminder:s1', { scheduleId: undefined }))).toBe(false)
    expect(routineReminder(notice('agent:x', { kind: 'done' }))).toBe(false)
  })

  it('snoozes for an hour, until tomorrow morning or until next Monday morning', () => {
    const wednesday = new Date(2026, 11, 2, 15, 30).getTime()
    expect(snoozeUntil('hour', wednesday)).toBe(wednesday + 3_600_000)
    expect(new Date(snoozeUntil('tomorrow', wednesday))).toEqual(new Date(2026, 11, 3, 9, 0))
    expect(new Date(snoozeUntil('next-week', wednesday))).toEqual(new Date(2026, 11, 7, 9, 0))
  })

  it('puts next week a full week away on a Monday, and a day away on a Sunday', () => {
    expect(new Date(snoozeUntil('next-week', new Date(2026, 11, 7, 8, 0).getTime()))).toEqual(new Date(2026, 11, 14, 9))
    expect(new Date(snoozeUntil('next-week', new Date(2026, 11, 6, 22, 0).getTime()))).toEqual(new Date(2026, 11, 7, 9))
  })
})
