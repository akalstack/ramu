import { expect, it } from 'vitest'
import { DEFAULT_QUIET_UNTIL_NEEDED } from '@ramu/shared/chat/noticeRouting'
import type { GoneQuietItem, QuietThread } from '@ramu/shared/goneQuiet'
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
  return { quiet: new GoneQuiet(host), told, memories, reads: () => mailReads }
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

it('keeps a Not urgent rule with a memory note, extends it on a second mark, and ends both on Undo', () => {
  const { quiet, memories } = setup()
  const target = { class: 'mail' as const, scope: { to: 'ana@example.com' }, since: now - 4 * DAY }
  const first = quiet.notUrgent(target, now)
  expect(first.days).toBe(7)
  expect(memories.get(first.memoryId!)?.text).toBe('Mail to ana@example.com without a reply isn’t urgent for 7 days')
  const again = quiet.notUrgent({ ...target, since: now - 6 * DAY }, now)
  expect(again.id).toBe(first.id)
  expect(again.days).toBe(9)
  expect(quiet.rules()).toHaveLength(1)
  quiet.undo(first.id)
  expect(quiet.rules()).toEqual([])
  expect(memories.get(first.memoryId!)?.active).toBe(false)
})

it('ends a rule whose memory note was forgotten in Memory', () => {
  const { quiet, memories } = setup()
  const rule = quiet.notUrgent({ class: 'approval', scope: {}, since: now }, now)
  memories.set(rule.memoryId!, { text: '', active: false })
  expect(quiet.rules()).toEqual([])
})

it('does not tell the person about what a rule already covers', async () => {
  const { quiet, told } = setup()
  quiet.notUrgent({ class: 'mail', scope: { to: 'ana@example.com' }, since: now - 4 * DAY }, now)
  await quiet.tick(now)
  expect(told).toEqual([])
})
