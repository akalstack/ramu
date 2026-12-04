import { expect, it } from 'vitest'
import type { Task } from '@ramu/shared/types'
import type { MorningBrief } from '@ramu/shared/morningBrief'
import { MorningBriefs, type MorningBriefHost } from '../src/background/morningBrief'

const at = (day: number, hours: number, minutes = 0) => new Date(2026, 11, day, hours, minutes).getTime()

const task = (id: string, fields: Partial<Task> = {}): Task => ({
  id,
  projectId: 'p',
  title: id,
  mode: 'current',
  workspaceId: null,
  status: 'idle',
  createdAt: 0,
  pinnedAt: null,
  lastActiveAt: 0,
  ...fields,
})

function fakeHost(time = '08:00') {
  const state = new Map<string, unknown>()
  const sent: { brief: MorningBrief; previousDay: string | null }[] = []
  const dismissed: string[] = []
  const settings = { time }
  const host: MorningBriefHost = {
    time: () => settings.time,
    threads: async () => [task('fixed'), task('asks', { executionState: 'needs-input' })],
    projects: () => [],
    results: () => new Map([['fixed', at(4, 23)]]),
    schedules: () => [],
    cleanup: () => ({ archived: 3, deleted: 1, worktrees: 1, bytes: 10, undoable: 3, lowDisk: false }),
    getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setState: (key, value) => void state.set(key, structuredClone(value)),
    deliver: (brief, previousDay) => void sent.push({ brief, previousDay }),
    dismiss: (day) => void dismissed.push(day),
  }
  return { host, sent, dismissed, settings }
}

it('goes out once at its time each day, as a notice, and shows as today’s card until put away', async () => {
  const fake = fakeHost()
  const briefs = new MorningBriefs(fake.host)
  await briefs.tick(at(5, 7, 59))
  expect(fake.sent).toEqual([])
  expect(await briefs.today(at(5, 7, 59))).toBeNull()

  await briefs.tick(at(5, 8))
  await briefs.tick(at(5, 9))
  expect(fake.sent).toHaveLength(1)
  const brief = fake.sent[0]!.brief
  expect(brief.day).toBe('2026-12-05')
  expect(brief.finished.items.map((item) => item.taskId)).toEqual(['fixed'])
  expect(brief.waiting.items.map((item) => item.taskId)).toEqual(['asks'])
  // Saturday's brief carries no cleanup line; that is Monday's.
  expect(brief.cleanup).toBeNull()
  expect((await briefs.today(at(5, 12)))?.day).toBe('2026-12-05')

  briefs.dismiss('2026-12-05')
  expect(fake.dismissed).toEqual(['2026-12-05'])
  expect(await briefs.today(at(5, 13))).toBeNull()
  // Yesterday's card is gone the next day before the new brief goes out.
  expect(await briefs.today(at(6, 7))).toBeNull()
})

it('counts finished work from the brief before, clears that brief’s notice, and adds the cleanup line on Monday', async () => {
  const fake = fakeHost()
  const briefs = new MorningBriefs(fake.host)
  await briefs.tick(at(6, 8))
  await briefs.tick(at(7, 8))
  const monday = fake.sent[1]!
  expect(monday.previousDay).toBe('2026-12-06')
  expect(monday.brief.since).toBe(at(6, 8))
  // The thread finished before Sunday's brief, so Monday's does not count it again.
  expect(monday.brief.finished.count).toBe(0)
  expect(monday.brief.cleanup).toMatchObject({ archived: 3, undoable: 3 })
})

it('sends nothing and shows no card while the brief is off', async () => {
  const fake = fakeHost('off')
  const briefs = new MorningBriefs(fake.host)
  await briefs.tick(at(5, 12))
  expect(fake.sent).toEqual([])
  expect(await briefs.today(at(5, 12))).toBeNull()
})
