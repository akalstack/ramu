import { expect, it } from 'vitest'
import { DEFAULT_QUIET_UNTIL_NEEDED } from '@ramu/shared/chat/noticeRouting'
import type { GoneQuietItem, NotUrgentTarget, QuietThread } from '@ramu/shared/goneQuiet'
import { GoneQuiet, type GoneQuietHost } from '../src/background/goneQuiet'

const DAY = 86_400_000
const now = Date.UTC(2026, 11, 7, 12)

function setup(options: { threads?: QuietThread[]; mailbox?: boolean } = {}) {
  const state = new Map<string, unknown>()
  const memories = new Map<string, { text: string; active: boolean }>()
  const told: GoneQuietItem[][] = []
  let mailReads = 0
  const host: GoneQuietHost = {
    preferences: () => DEFAULT_QUIET_UNTIL_NEEDED,
    threads: async () => options.threads ?? [],
    pullRequestUpdated: () => now - 5 * DAY,
    mailboxes: async () => options.mailbox ?? true,
    unansweredMail: async () => {
      mailReads++
      return [
        {
          key: 'google:gmail:t1',
          mailbox: 'Gmail',
          to: 'ana@example.com',
          subject: 'Quote for March',
          sentAt: now - 4 * DAY,
          url: 'https://mail.google.com/mail/u/0/#all/t1',
        },
      ]
    },
    getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setState: (key, value) => void state.set(key, value),
    remember: (rule, text) => {
      const id = rule.memoryId ?? `m${memories.size + 1}`
      memories.set(id, { text, active: true })
      return id
    },
    forget: (id) => void memories.set(id, { ...memories.get(id)!, active: false }),
    remembered: (id) => memories.get(id)?.active ?? false,
    notify: (items) => void told.push(items),
    changed: () => {},
  }
  return { quiet: new GoneQuiet(host), told, memories, state, reads: () => mailReads }
}

it('reads mail once per interval and tells the person about each newly quiet item once', async () => {
  const { quiet, told, reads } = setup()
  await quiet.tick(now)
  await quiet.tick(now + 60_000)
  expect(reads()).toBe(1)
  expect(told.map((items) => items.map((item) => item.id))).toEqual([['mail:google:gmail:t1']])
  await quiet.tick(now + DEFAULT_QUIET_UNTIL_NEEDED.checkEveryHours * 3_600_000)
  expect(reads()).toBe(2)
  expect(told).toHaveLength(1)
  const snapshot = await quiet.snapshot(now)
  expect(snapshot.items[0]).toMatchObject({ kind: 'mail', reason: 'no-reply', to: 'ana@example.com' })
  expect(snapshot.mail).toBe(true)
})

it('lists no mail without a signed-in mailbox', async () => {
  const { quiet, reads } = setup({ mailbox: false })
  await quiet.tick(now)
  expect(reads()).toBe(0)
  expect(await quiet.snapshot(now)).toMatchObject({ items: [], mail: false, checkedAt: null })
})

const later = (key: string, target: NotUrgentTarget | undefined, until: number | null = null) => ({
  key,
  title: key,
  until,
  fingerprint: 'f',
  ...(target ? { target } : {}),
})

it('keeps an item in Later until its time, then lets it go', async () => {
  const { quiet } = setup()
  const { entry, rule } = quiet.putLater(later('quiet:a', undefined, now + DAY), now)
  expect(rule).toBeNull()
  expect((await quiet.snapshot(now)).later.map((item) => item.id)).toEqual([entry.id])
  expect((await quiet.snapshot(now + DAY)).later).toEqual([])
})

it('brings an item back on request', () => {
  const { quiet } = setup()
  const { entry } = quiet.putLater(later('quiet:a', undefined), now)
  quiet.bringBack(entry.id, now)
  expect(quiet.later(now)).toEqual([])
})

it('learns a rule with a memory note when the same kind of thing goes to Later twice, and ends both on Undo', () => {
  const { quiet, memories } = setup()
  const target = { class: 'mail' as const, scope: { to: 'ana@example.com' }, since: now - 4 * DAY }
  expect(quiet.putLater(later('quiet:mail:1', target), now).rule).toBeNull()
  // The same item again is not a repeat.
  expect(quiet.putLater(later('quiet:mail:1', target), now).rule).toBeNull()
  const { rule } = quiet.putLater(later('quiet:mail:2', target), now)
  expect(rule).toMatchObject({ days: 7, laterCount: 2 })
  expect(memories.get(rule!.memoryId!)?.text).toBe(
    'Mail to ana@example.com without a reply waits 7 days before it shows',
  )
  expect(quiet.rules()).toHaveLength(1)
  // Another place is another kind of thing.
  expect(quiet.putLater(later('quiet:mail:3', { ...target, scope: { to: 'bo@example.com' } }), now).rule).toBeNull()
  quiet.undo(rule!.id)
  expect(quiet.rules()).toEqual([])
  expect(memories.get(rule!.memoryId!)?.active).toBe(false)
})

it('moves rules made by Not urgent over as learned rules', () => {
  const { quiet, state } = setup()
  const old = { id: 'r1', class: 'approval', scope: {}, days: 4, createdAt: now, updatedAt: now }
  state.set('not-urgent-rules', [old])
  expect(quiet.rules()).toEqual([old])
  expect(state.get('not-urgent-rules')).toBeNull()
  expect(state.get('learned-rules')).toEqual([old])
})

it('ends a rule whose memory note was forgotten in Memory', () => {
  const { quiet, memories } = setup()
  const rule = quiet.learn({ class: 'approval', scope: {}, since: now }, 2, now)
  memories.set(rule.memoryId!, { text: '', active: false })
  expect(quiet.rules()).toEqual([])
})

it('does not tell the person about what a rule already covers', async () => {
  const { quiet, told } = setup()
  quiet.learn({ class: 'mail', scope: { to: 'ana@example.com' }, since: now - 4 * DAY }, 2, now)
  await quiet.tick(now)
  expect(told).toEqual([])
})

it('does not tell the person about what they put in Later', async () => {
  const { quiet, told } = setup()
  quiet.putLater(later('quiet:mail:google:gmail:t1', undefined, now + DAY), now)
  await quiet.tick(now)
  expect(told).toEqual([])
})
