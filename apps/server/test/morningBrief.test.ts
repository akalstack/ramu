import { expect, it } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { briefLine, type MorningBrief } from '@ramu/shared/morningBrief'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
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
  const notices: NeedsYouNotice[] = []
  const host: MorningBriefHost = {
    time: () => settings.time,
    threads: async () => [task('fixed'), task('asks', { executionState: 'needs-input' })],
    projects: () => [],
    results: () => new Map([['fixed', at(4, 23)]]),
    routines: () => [],
    cleanup: () => ({ archived: 3, deleted: 1, worktrees: 1, bytes: 10, undoable: 3, lowDisk: false }),
    notices: () => notices,
    getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setState: (key, value) => void state.set(key, structuredClone(value)),
    deliver: (brief, previousDay) => void sent.push({ brief, previousDay }),
    dismiss: (day) => void dismissed.push(day),
  }
  return { host, sent, dismissed, settings, notices }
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

it('lists a check that went red overnight with Fix it, from the host’s own notices', async () => {
  const fake = fakeHost()
  fake.notices.push(
    {
      id: 'check:https://github.com/o/api/pull/7:abc',
      taskId: '',
      sessionId: '',
      kind: 'check',
      title: '#7 Delivery ETA',
      body: 'Checks failed',
      at: at(5, 2, 10),
      url: 'https://github.com/o/api/pull/7',
      repoId: 'repo-api',
    },
    { id: 'agent:s1', taskId: 'asks', sessionId: 's1', kind: 'input', title: 'asks', body: 'Needs your input', at: 1 },
  )
  const briefs = new MorningBriefs(fake.host)
  await briefs.tick(at(5, 8))
  const brief = fake.sent[0]!.brief
  // Thread notices are already in the brief's own parts; only what the host saw for itself is an alert.
  expect(brief.alerts).toEqual([
    expect.objectContaining({ kind: 'check', title: '#7 Delivery ETA', action: 'fix', at: at(5, 2, 10) }),
  ])
  expect(briefLine(brief)).toMatch(/^1 to fix · /)
})

it('reads the chosen accounts before the brief goes out and counts their mail and meetings in its notice', async () => {
  const fake = fakeHost()
  const prepared: string[] = []
  const reply = {
    kind: 'reply' as const,
    id: 'reply:g:gmail:q1',
    source: 'g:gmail',
    account: 'me@example.com',
    service: 'Gmail',
    messageId: 'q1',
    from: 'ana@example.com',
    to: 'ana@example.com',
    subject: 'Numbers',
    at: at(4, 9),
    reason: 'question' as const,
    draft: 'Yes',
  }
  fake.host.accounts = {
    prepare: async (day) => void prepared.push(day),
    today: (day) => (prepared.includes(day) ? { items: [reply], count: 1, failed: [] } : null),
  }
  const briefs = new MorningBriefs(fake.host)
  await briefs.tick(at(5, 8))
  expect(prepared).toEqual(['2026-12-05'])
  expect(fake.sent[0]!.brief.accounts?.items).toEqual([reply])
  expect(briefLine(fake.sent[0]!.brief)).toContain('1 email to answer')
})

it('gives finished rows their outcome from the thread’s latest message and leaves out what the host archived', async () => {
  const fake = fakeHost()
  fake.host.threads = async () => [task('fixed'), task('old-chat', { status: 'ready-for-review' })]
  fake.host.results = () =>
    new Map([
      ['fixed', at(4, 23)],
      ['old-chat', at(4, 22)],
    ])
  fake.host.archived = () => new Set(['old-chat'])
  fake.host.reply = (taskId) => (taskId === 'fixed' ? 'The login bug is fixed. Tests pass.' : null)
  const briefs = new MorningBriefs(fake.host)
  await briefs.tick(at(5, 8))
  const brief = fake.sent[0]!.brief
  expect(brief.finished.items.map((item) => [item.taskId, item.outcome])).toEqual([
    ['fixed', 'The login bug is fixed. Tests pass.'],
  ])
})
