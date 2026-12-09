import { expect, it } from 'vitest'
import { buildNeedsYou, briefRowLater, briefRows, type NeedsYouChat } from '../src/needsYou'
import { LATER_CHANGE_MS, laterHolds, laterKey, laterPredicate, laterUntil, laterUntilText } from '../src/needsYouLater'
import { NEEDS_YOU_ORDER, TRIAGE_OF_PLACE, TRIAGE_ORDER, placesOf } from '../src/needsYouOrder'

const now = new Date(2026, 11, 7, 15, 30).getTime()
const entry = (fields: { until: number | null; fingerprint?: string; createdAt?: number }) => ({
  id: 'l',
  key: 'k',
  title: 't',
  fingerprint: 'f',
  createdAt: now,
  ...fields,
})

it('comes back at nine tomorrow, at nine on a chosen day, or once it changes', () => {
  expect(new Date(laterUntil({ kind: 'tomorrow' }, now)!)).toEqual(new Date(2026, 11, 8, 9))
  expect(new Date(laterUntil({ kind: 'date', at: new Date(2026, 11, 20, 18).getTime() }, now)!)).toEqual(
    new Date(2026, 11, 20, 9),
  )
  expect(laterUntil({ kind: 'change' }, now)).toBeNull()
})

it('holds a timed item until its time, and a changing one until it changes or a month passes', () => {
  expect(laterHolds(entry({ until: now + 1 }), 'f', now)).toBe(true)
  expect(laterHolds(entry({ until: now }), 'f', now)).toBe(false)
  expect(laterHolds(entry({ until: null }), 'f', now)).toBe(true)
  expect(laterHolds(entry({ until: null }), 'g', now)).toBe(false)
  expect(laterHolds(entry({ until: null }), 'f', now + LATER_CHANGE_MS)).toBe(false)
})

it('says when an item comes back', () => {
  expect(laterUntilText({ until: null }, now).text).toBe('Until it changes')
  expect(laterUntilText({ until: laterUntil({ kind: 'tomorrow' }, now) }, now).text).toBe('Until tomorrow')
  expect(laterUntilText({ until: now + 5 * 86_400_000 }, now)).toEqual({
    text: 'Until {0}',
    date: now + 5 * 86_400_000,
  })
})

it('takes a thread row out of Needs you and its count while it is in Later, until the thread moves', () => {
  const chat: NeedsYouChat = {
    id: 'a',
    taskId: 'a',
    computerId: 'mac',
    status: 'failed',
    lastActiveAt: now - 1000,
    sessionId: 's',
  }
  const row = briefRows(buildNeedsYou({ chats: [chat], now }))[0]!
  const { key, fingerprint } = briefRowLater(row)
  expect(key).toBe(laterKey.thread('a', 'failure'))
  const later = laterPredicate([{ computerId: 'mac', later: [{ ...entry({ until: null, fingerprint }), key }] }], now)
  expect(buildNeedsYou({ chats: [chat], later, now }).needsYou).toBe(0)
  expect(buildNeedsYou({ chats: [{ ...chat, lastActiveAt: now }], later, now }).needsYou).toBe(1)
  // Only on the host it was put away on.
  expect(buildNeedsYou({ chats: [{ ...chat, computerId: 'pc' }], later, now }).needsYou).toBe(1)
})

it('puts every Needs you place in one triage group', () => {
  expect(NEEDS_YOU_ORDER.every((place) => TRIAGE_ORDER.includes(TRIAGE_OF_PLACE[place]))).toBe(true)
  expect(placesOf('decide')).toEqual(['questions', 'approvals', 'goals', 'held', 'other', 'reminders'])
  expect(placesOf('failed')).toEqual(['stranded', 'incidents', 'failed'])
  expect(placesOf('review')).toEqual(['pages', 'reviews'])
  expect(placesOf('quiet')).toEqual(['quiet'])
})
