import { describe, expect, it } from 'vitest'
import { endedRuns, reminderNotice, routineReminder, snoozeUntil } from '../src/reminders'
import type { NeedsYouNotice } from '../src/chat/notices'

const notice = (id: string, extra: Partial<NeedsYouNotice> = {}): NeedsYouNotice => ({
  id,
  taskId: '',
  sessionId: '',
  kind: 'reminder',
  routineId: 's1',
  title: 'Water the plants',
  body: '',
  at: 0,
  ...extra,
})

describe('reminders', () => {
  it('offers Done and Snooze only on a routine’s own reminder', () => {
    expect(routineReminder(notice('reminder:s1'))).toBe(true)
    expect(routineReminder(notice('routine-paused:s1'))).toBe(false)
    expect(routineReminder(notice('reminder:s1', { routineId: undefined }))).toBe(false)
    expect(routineReminder(notice('agent:x', { kind: 'done' }))).toBe(false)
  })

  it('announces a run that could not start, but not a routine that was paused', () => {
    expect(
      ['reminder:s1', 'wait:s1', 'routine-failed:s1', 'routine-paused:s1'].map((id) => reminderNotice(notice(id))),
    ).toEqual([true, true, true, false])
  })

  it('finds the runs that ended since the list was last read, once each', () => {
    const now = 1_000_000_000
    const run = (id: string, at = now) => notice(`agent:${id}`, { kind: 'done', routineRun: `run-${id}-${at}`, at })
    const plain = notice('agent:plain', { kind: 'done', at: now })
    expect(endedRuns([run('a'), plain], [], now)).toEqual([run('a')])
    expect(endedRuns([run('a')], [run('a')], now)).toEqual([])
    // The same thread's next run is news again; what ended before this app connected, or long ago, is not.
    expect(endedRuns([run('a')], [run('a', now - 5)], now)).toHaveLength(1)
    expect(endedRuns([run('a')], undefined, now)).toEqual([])
    expect(endedRuns([run('a', now - 3_600_000)], [], now)).toEqual([])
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
