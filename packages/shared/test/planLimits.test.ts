import { expect, it } from 'vitest'
import type { UsageReading } from '../src/types'
import { loginCount, loginMark, loginLine, planCells, planColumns, planWindow } from '../src/usage/planLimits'

const now = new Date(2026, 11, 29, 12, 0).getTime()
const hour = 3_600_000
const reading = (more: Partial<UsageReading> = {}): UsageReading => ({
  provider: 'claude-code',
  window: 'weekly',
  usedPercent: 23,
  status: 'ok',
  updatedAt: now,
  ...more,
})
const words = (more: Partial<UsageReading>, language: 'en' | 'id' = 'en') => {
  const { left, tone, note, noteTone, missing } = planWindow(reading(more), language, now)
  return { left, tone, note: note.replace(/\u00a0|\u202f/g, ' '), noteTone, missing }
}

it('says in words what stands out, and leaves a normal reading quiet', () => {
  // Half the window passed with less than half used.
  expect(words({ resetsAt: now + 84 * hour })).toEqual({
    left: 77,
    tone: 'ok',
    note: 'resets Sat 12:00 AM',
    noteTone: 'quiet',
    missing: null,
  })
  expect(words({ usedPercent: 75, resetsAt: now + 17 * hour })).toMatchObject({
    tone: 'warn',
    note: 'Nearly out · resets 5:00 AM',
    noteTone: 'warn',
  })
  expect(
    words({ window: 'five_hour', usedPercent: 100, status: 'limited', resetsAt: now + 176 * 60_000 }),
  ).toMatchObject({ left: 0, tone: 'bad', note: 'Limit reached · back in 2h 56m', noteTone: 'bad' })
  expect(words({ status: 'limited', resetsAt: now + 48 * hour }).note).toBe('Limit reached · back Thu 12:00 PM')
  expect(words({ status: 'limited' }).note).toBe('Limit reached')
  expect(words({ status: 'limited', resetsAt: now + 2 * hour }).note).toBe('Limit reached · back in 2h')
  expect(words({}).note).toBe('No reset time reported')
  expect(words({ resetsAt: now - 1 }).note).toBe('Reset time passed, waiting for an update')
  expect(words({ status: 'limited', resetsAt: now + 45 * 60_000 }, 'id').note).toBe(
    'Batas tercapai · kembali dalam 45 mnt',
  )
})

it('warns about running out early only once enough of the window has passed to say so', () => {
  const at = (elapsed: number, usedPercent: number) =>
    words({ window: 'five_hour', usedPercent, resetsAt: now + (1 - elapsed) * 5 * hour })
  expect(at(0.4, 60)).toMatchObject({ tone: 'ok', note: 'May run out before 3:00 PM', noteTone: 'warn' })
  expect(at(0.05, 30).noteTone).toBe('quiet')
  expect(at(0.6, 60).noteTone).toBe('quiet')
})

it('says what is missing when no percentage was reported', () => {
  expect(words({ source: 'notice' })).toMatchObject({ left: null, missing: 'Limit reported, usage unavailable' })
  // A notice of a reached limit says so once, without a percentage nobody measured.
  expect(words({ source: 'notice', status: 'limited', usedPercent: 100 })).toMatchObject({
    left: null,
    missing: null,
    note: 'Limit reached',
  })
  expect(words({ usedPercent: NaN })).toMatchObject({ left: null, missing: 'Not reported' })
  expect(planWindow(reading(), 'en', now).label).toBe('Weekly: 77% left, No reset time reported')
})

it('marks where an even use of the window would stand, and says it in words', () => {
  const at = (more: Partial<UsageReading>) => planWindow(reading({ window: 'five_hour', ...more }), 'en', now)
  const even = { resetsAt: now + 2 * hour }
  expect(at({ ...even, usedPercent: 30 })).toMatchObject({
    mark: 40,
    markText: '60% of the window passed, 70% left',
    noteTone: 'quiet',
  })
  expect(at({ ...even, usedPercent: 30 }).label).toContain('70% left, 60% of the window passed, ')
  // Ahead of pace, the bar ends before the mark and the line warns.
  expect(at({ ...even, usedPercent: 75 })).toMatchObject({ mark: 40, left: 25, noteTone: 'warn' })
  for (const none of [
    { ...even, usedPercent: 100, status: 'limited' as const },
    { ...even, source: 'notice' as const },
    { ...even, usedPercent: NaN },
    { ...even, window: 'quota' as const },
    { resetsAt: now - 1 },
    {},
  ])
    expect(at(none)).toMatchObject({ mark: null, markText: null })
})

it('gives every row the same columns and leaves the place of a window it lacks empty', () => {
  const rows = [
    { readings: [reading({ scope: 'Opus' }), reading()] },
    { readings: [reading({ window: 'monthly' }), reading({ window: 'five_hour' })] },
  ]
  const columns = planColumns(rows)
  const names = (row: (typeof rows)[number]) =>
    planCells(row.readings, columns).map((cell) => cell && `${cell.scope ?? ''}${cell.window}`)
  expect(names(rows[0]!)).toEqual([null, 'weekly', null, 'Opusweekly'])
  expect(names(rows[1]!)).toEqual(['five_hour', null, 'monthly', null])
})

it('marks the login in use, counts room only when some have none, and names places in plain words', () => {
  expect([
    loginMark({ inUse: true, chosen: true }),
    loginMark({ inUse: false, chosen: true }),
    loginMark({ inUse: false, chosen: false }),
  ]).toEqual(['In use', 'Selected', null])
  const free = { readings: [reading()] }
  const full = { readings: [reading({ status: 'limited', usedPercent: 100 })] }
  expect([loginCount([free], 'en'), loginCount([free, free], 'en'), loginCount([free, full], 'en')]).toEqual([
    null,
    '2 logins',
    '2 logins · 1 with room',
  ])
  const place = (hostId: string) => ({ hostId, host: hostId.toUpperCase(), inUse: false })
  const line = (where: string[], more: { plan?: string; own?: string; hosts?: boolean } = {}) =>
    loginLine(
      { where: where.map(place), ...(more.plan ? { plan: more.plan } : {}) },
      { own: more.own ?? null, hosts: more.hosts ?? true, language: 'en' },
    )
  expect(line(['b', 'a'], { plan: 'pro', own: 'a' })?.text).toBe('Pro · this computer, B')
  expect(line(['c', 'b', 'a'], { plan: 'pro', own: 'a' })).toEqual({
    text: 'Pro · this computer +2',
    all: 'Pro · this computer, C, B',
    more: 2,
  })
  expect(line(['a'], { own: 'a' })?.text).toBe('This computer')
  expect(line(['b'], { plan: 'pro', hosts: false })?.text).toBe('Pro')
  expect(line(['b'], { hosts: false })).toBeNull()
})
