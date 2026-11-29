import { expect, it } from 'vitest'
import { CUT_OFF_SEND } from '../src/composer/outbox'
import {
  loadUnsentSubmissions,
  saveUnsentSubmissions,
  sendUnderway,
  settleUnsent,
  trackSend,
  type SendResult,
} from '../src/views/agent/lib/unsentSubmissions'
import { unsentReason } from '../src/views/agent/lib/messages'
import type { PendingSubmission } from '../src/views/agent/lib/pendingSubmission'

const memory = () => {
  const entries = new Map<string, string>()
  return {
    entries,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
}
const send = (id: string, state: PendingSubmission['state']): PendingSubmission => ({
  id,
  text: `message ${id}`,
  attachments: [],
  afterEvent: 4,
  queuedIds: [],
  sentAt: 1,
  state,
  ...(state === 'failed' ? { error: 'Connection lost' } : {}),
  payload: { outgoing: `message ${id}`, mode: 'queue', context: [], compactFirst: false, reviews: [] },
})

it('keeps failed sends and ones cut off by closing the app, but never one the host took', () => {
  const store = memory()
  saveUnsentSubmissions(store, 's1', [send('a', 'failed'), send('b', 'sending'), send('c', 'sent')])
  expect(loadUnsentSubmissions(store, 's1')).toEqual([
    send('a', 'failed'),
    { ...send('b', 'failed'), error: CUT_OFF_SEND },
  ])
  expect(loadUnsentSubmissions(store, 's2')).toEqual([])
})

it('follows a send still on its way when its thread is reopened, and keeps how it ended', async () => {
  const store = memory()
  let end!: (result: SendResult) => void
  saveUnsentSubmissions(store, 's1', [send('a', 'sending'), send('b', 'failed')])
  const result = trackSend('a', new Promise<SendResult>((resolve) => (end = resolve)))
  expect(loadUnsentSubmissions(store, 's1').map((item) => item.state)).toEqual(['sending', 'failed'])
  expect(sendUnderway('a')).toBe(result)
  // The thread is closed when the host answers.
  settleUnsent(store, 's1', 'a', { state: 'sent' })
  end({ state: 'sent' })
  expect(await result).toEqual({ state: 'sent' })
  expect(sendUnderway('a')).toBeUndefined()
  expect(loadUnsentSubmissions(store, 's1').map((item) => item.id)).toEqual(['b'])
})

it('never calls a message unsent when it may have arrived', () => {
  expect(unsentReason(CUT_OFF_SEND)).toBe(CUT_OFF_SEND)
  expect(unsentReason('Refused')).toBe('Not sent: Refused')
})

it('forgets the thread once nothing failed is left, and ignores what it cannot read', () => {
  const store = memory()
  saveUnsentSubmissions(store, 's1', [send('a', 'failed')])
  saveUnsentSubmissions(store, 's1', [])
  expect(store.entries.size).toBe(0)
  store.setItem('ramu.failed-sends.s1', '{not json')
  expect(loadUnsentSubmissions(store, 's1')).toEqual([])
  store.setItem('ramu.failed-sends.s1', JSON.stringify([{ id: 'x' }, send('a', 'failed')]))
  expect(loadUnsentSubmissions(store, 's1').map((item) => item.id)).toEqual(['a'])
})
