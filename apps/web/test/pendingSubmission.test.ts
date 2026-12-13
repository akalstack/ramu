import { expect, it } from 'vitest'
import type { AgentEvent, Attachment, QueuedMessage } from '@ramu/shared/types'
import { placeSubmissions, submissionEchoes, type PendingSubmission } from '../src/views/agent/lib/pendingSubmission'
const pending: PendingSubmission = {
  id: 'a',
  text: 'Hello',
  attachments: [],
  afterEvent: 1,
  queuedIds: ['older'],
  sentAt: 1,
  state: 'sending',
  payload: { outgoing: 'Hello', mode: 'queue', context: [], reviews: [] },
}
const old: AgentEvent = { kind: 'user', text: 'Hello' }
/** The sends still to show: those the host has not echoed. */
const unechoedSubmissions = (items: PendingSubmission[], events: AgentEvent[], queue: QueuedMessage[]) => {
  const echoes = submissionEchoes(items, events, queue)
  return items.filter((item) => !echoes.has(item.id))
}
const visible = (item: PendingSubmission, events: AgentEvent[], queue: QueuedMessage[] = []) =>
  unechoedSubmissions([item], events, queue).length === 1
it('shows a send before the host replies without confusing an older identical message for it', () => {
  expect(visible(pending, [old])).toBe(true)
})
it('replaces a send with the host echo, including attached file context', () => {
  expect(visible(pending, [old, { kind: 'user', text: 'Hello\n\n<ramu-context>\nFiles' }])).toBe(false)
})
it('keeps a send for unrelated messages and sub-agent output', () => {
  expect(
    visible(pending, [
      old,
      { kind: 'user', text: 'Hello', agentId: 'helper' },
      { kind: 'user', text: 'Other message' },
    ]),
  ).toBe(true)
})
it('replaces a send with a newly accepted durable queue entry', () => {
  const queued: QueuedMessage = { id: 'older', text: 'Hello', mode: 'queue' }
  expect(visible(pending, [old], [queued])).toBe(true)
  expect(visible(pending, [old], [{ ...queued, id: 'new' }])).toBe(false)
})
it('matches attachment-only messages by their exact attachment identities', () => {
  const attachments = [{ id: 'image' }] as Attachment[]
  const sent = { ...pending, text: '', attachments }
  expect(visible(sent, [old, { kind: 'user', text: '', attachments }])).toBe(false)
  expect(visible(sent, [old, { kind: 'user', text: '', attachments: [{ id: 'different' }] as Attachment[] }])).toBe(
    true,
  )
})
it('lets each echo stand for one send, so two identical messages each wait for their own copy', () => {
  const second = { ...pending, id: 'b' }
  const echo: AgentEvent = { kind: 'user', text: 'Hello' }
  expect(unechoedSubmissions([pending, second], [old, echo], []).map((item) => item.id)).toEqual(['b'])
  expect(unechoedSubmissions([pending, second], [old, echo, echo], [])).toEqual([])
})
it('keeps a failed send on screen until the host shows it got it after all', () => {
  const failed = { ...pending, state: 'failed' as const, error: 'Timed out' }
  expect(visible(failed, [old])).toBe(true)
  expect(visible(failed, [old, { kind: 'user', text: 'Hello' }])).toBe(false)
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

it('shows a queued send once after a reconnect: the host queue entry from before reload replaces it', () => {
  // Reloaded: the send kept from before the restart, and the host's queue now holding it under its own id.
  const kept = { ...pending, state: 'sent' as const }
  const host: QueuedMessage = { id: 'host-1', text: 'Hello', mode: 'queue' }
  const shown = unechoedSubmissions([kept], [old], [host])
  expect(placeSubmissions(shown, true).tray).toEqual([])
})
it('replaces a send that ended in a space, queued or steered, instead of showing it twice', () => {
  const spaced = { ...pending, text: 'Hello ', payload: { ...pending.payload, outgoing: 'Hello ' } }
  expect(visible(spaced, [old, { kind: 'user', text: 'Hello ', steered: true }])).toBe(false)
  expect(visible(spaced, [old], [{ id: 'new', text: 'Hello ', mode: 'steer' }])).toBe(false)
})

it('names the host message that stands for each send, one for one, and none for a queue entry', () => {
  const first: AgentEvent = { kind: 'user', text: 'Hello' }
  const second: AgentEvent = { kind: 'user', text: 'Hello' }
  const echoes = submissionEchoes([pending, { ...pending, id: 'b' }], [old, first, second], [])
  expect(echoes.get('a')).toBe(first)
  expect(echoes.get('b')).toBe(second)
  expect(submissionEchoes([pending], [old], [{ id: 'new', text: 'Hello' }]).get('a')).toBeNull()
})
it('finds its copy by id, from the send through history read again after a reconnect', () => {
  const echo: AgentEvent = { kind: 'user', text: 'Hello', messageId: 'a' }
  // Read again, the history holds the message before the place it was sent from.
  expect(visible({ ...pending, afterEvent: 50 }, [old, echo])).toBe(false)
  expect(visible(pending, [old, { ...echo, messageId: 'first', mergedIds: ['a'] }])).toBe(false)
  expect(visible(pending, [echo], [{ id: 'a', text: 'Hello', mode: 'queue' }])).toBe(false)
  expect(visible(pending, [echo, { ...echo, messageId: 'b' }], [])).toBe(false)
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
