import { expect, it } from 'vitest'
import type { AgentEvent, QueuedMessage } from '@ramu/shared/types'
import { placeSubmissions, submissionEchoes, type PendingSubmission } from '../src/views/agent/lib/pendingSubmission'
const pending: PendingSubmission = {
  id: 'a',
  text: 'Hello',
  attachments: [],
  sentAt: 1,
  state: 'sending',
  payload: { outgoing: 'Hello', mode: 'queue', context: [], reviews: [] },
}
const old: AgentEvent = { kind: 'user', text: 'Hello', messageId: 'earlier' }
/** The sends still to show: those the host has not echoed. */
const unechoedSubmissions = (items: PendingSubmission[], events: AgentEvent[], queue: QueuedMessage[]) => {
  const echoes = submissionEchoes(items, events, queue)
  return items.filter((item) => !echoes.has(item.id))
}
const visible = (item: PendingSubmission, events: AgentEvent[], queue: QueuedMessage[] = []) =>
  unechoedSubmissions([item], events, queue).length === 1
it('shows a send before the host replies without confusing an earlier identical message for it', () => {
  expect(visible(pending, [old])).toBe(true)
  expect(visible(pending, [old, { kind: 'user', text: 'Hello' }])).toBe(true)
})
it('keeps a failed send on screen until the host shows it got it after all', () => {
  const failed = { ...pending, state: 'failed' as const, error: 'Timed out' }
  expect(visible(failed, [old])).toBe(true)
  expect(visible(failed, [old, { kind: 'user', text: 'Hello', messageId: 'a' }])).toBe(false)
})
it('ends the conversation with a steer sent while the agent works, queues the other, and keeps a failed one', () => {
  const steer = { ...pending, id: 's', payload: { ...pending.payload, mode: 'steer' as const } }
  const failed = { ...pending, id: 'f', state: 'failed' as const }
  expect(placeSubmissions([pending, steer, failed], true)).toEqual({
    tray: [pending],
    steers: [steer],
    transcript: [failed],
  })
  expect(placeSubmissions([pending, steer], false)).toEqual({ tray: [], steers: [], transcript: [pending, steer] })
})
it('names the host message that stands for each send, and none for a queue entry', () => {
  const echo: AgentEvent = { kind: 'user', text: 'Hello', messageId: 'a' }
  expect(submissionEchoes([pending], [old, echo], []).get('a')).toBe(echo)
  expect(submissionEchoes([pending], [old], [{ id: 'a', text: 'Hello', mode: 'queue' }]).get('a')).toBeNull()
})
it('finds its copy by id, from the send through history read again after a reconnect', () => {
  const echo: AgentEvent = { kind: 'user', text: 'Hello', messageId: 'a' }
  expect(visible(pending, [echo, old])).toBe(false)
  expect(visible(pending, [old, { ...echo, messageId: 'first', mergedIds: ['a'] }])).toBe(false)
  expect(visible(pending, [echo], [{ id: 'a', text: 'Hello', mode: 'queue' }])).toBe(false)
})
it('keeps identical messages apart by id', () => {
  const second = { ...pending, id: 'b' }
  const echo: AgentEvent = { kind: 'user', text: 'Hello', messageId: 'b' }
  expect(unechoedSubmissions([pending, second], [echo], []).map((item) => item.id)).toEqual(['a'])
  const queued: QueuedMessage = { id: 'elsewhere', text: 'Hello', mode: 'queue' }
  expect(unechoedSubmissions([pending], [echo], [queued]).map((item) => item.id)).toEqual(['a'])
})
it('looks for an edited send under the id it went out with', () => {
  const edited = { ...pending, key: 'edited' }
  expect(visible(edited, [{ kind: 'user', text: 'Hello', messageId: 'a' }])).toBe(true)
  expect(visible(edited, [{ kind: 'user', text: 'Hello', messageId: 'edited' }])).toBe(false)
})
