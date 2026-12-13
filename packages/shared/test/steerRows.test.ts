import { describe, expect, it } from 'vitest'
import { QUEUE_HANDOVER_MS, inQueueTray, queueHandover, queueRows } from '../src/chat/queueHandover'
import { forgetSteer, inConversation, releaseSteer, steerRows, steerTracker, type SentRow } from '../src/chat/steerRows'
import type { QueuedMessage } from '../src/types/agent'

const steer = (id: string, text: string): QueuedMessage => ({ id, text, mode: 'steer' })
const opening: SentRow = { ref: '1', text: 'Start' }

describe('steerRows', () => {
  it('keeps one key from the send, through the host queue, to the delivered message', () => {
    const state = steerTracker<QueuedMessage>()
    const keys = (rows: { key: string }[]) => rows.map((row) => row.key)
    const sent = [opening]
    expect(keys(steerRows(state, [steer('send', 'Use the other file')], [], sent, 0).rows)).toEqual(['send'])
    const hosted = steerRows(state, [], [steer('q1', 'Use the other file')], sent, 10)
    expect(hosted.rows).toEqual([{ key: 'send', item: steer('q1', 'Use the other file'), local: false, mine: true }])
    // The queue lets go a moment before the transcript has the message.
    const between = steerRows(state, [], [], sent, 20)
    expect(keys(between.rows)).toEqual(['send'])
    expect(between.waiting).toBe(true)
    const delivered = [...sent, { ref: '7', text: 'Use the other file', steered: true }]
    expect(steerRows(state, [], [], delivered, 30).rows).toEqual([])
    expect(state.delivered.get('7')).toBe('send')
  })

  it('does not take an earlier message with the same words for the one on its way', () => {
    const state = steerTracker<QueuedMessage>()
    const before = [{ ref: '1', text: 'continue' }]
    expect(steerRows(state, [], [steer('a', 'continue')], before, 0).rows).toHaveLength(1)
    expect(steerRows(state, [], [steer('a', 'continue')], before, 10).rows).toHaveLength(1)
  })

  it('hands several steers sent as one message to it, under the first key', () => {
    const state = steerTracker<QueuedMessage>()
    const host = [steer('a', 'One'), steer('b', 'Two')]
    steerRows(state, [], host, [opening], 0)
    const joined = [opening, { ref: '9', text: 'One\n\nTwo', steered: true }]
    expect(steerRows(state, [], host, joined, 10).rows).toEqual([])
    expect(state.delivered.get('9')).toBe('a')
  })

  it('drops a cancelled steer at once, and lets one moved to the queue come back when steered again', () => {
    const state = steerTracker<QueuedMessage>()
    const host = [steer('a', 'One'), steer('b', 'Two')]
    steerRows(state, [], host, [opening], 0)
    forgetSteer(state, 'a')
    releaseSteer(state, 'b')
    expect(steerRows(state, [], [host[0]!], [opening], 10).rows).toEqual([])
    expect(steerRows(state, [], [host[1]!], [opening], 20).rows.map((row) => row.key)).toEqual(['b'])
  })

  it('stops holding a steer that never shows in the transcript', () => {
    const state = steerTracker<QueuedMessage>()
    steerRows(state, [], [steer('a', 'One')], [opening], 0)
    steerRows(state, [], [], [opening], 10)
    expect(steerRows(state, [], [], [opening], 10 + QUEUE_HANDOVER_MS).rows).toEqual([])
  })
})

it('puts a steer in the conversation while the turn runs, and leaves queued and stranded ones in the stack', () => {
  const queued: QueuedMessage = { id: 'q', text: 'Then test', mode: 'queue' }
  expect(inConversation(steer('a', 'One'), true)).toBe(true)
  expect(inConversation(steer('a', 'One'), false)).toBe(false)
  expect(inConversation({ ...steer('a', 'One'), sending: true }, false)).toBe(true)
  expect(inConversation(queued, true)).toBe(false)
  expect(inQueueTray(queued)).toBe(true)
})

describe('messages named by id', () => {
  const named: SentRow = { ref: '1', text: 'continue', ids: ['start'] }

  it('keeps two identical steers apart and hands each to its own message', () => {
    const state = steerTracker<QueuedMessage>()
    const both = [steer('a', 'continue'), steer('b', 'continue')]
    steerRows(state, both, [], [named], 0)
    // The host lists the second first: nothing is told by its words.
    expect(steerRows(state, [both[0]!], [both[1]!], [named], 10).rows.map((row) => row.key)).toEqual(['a', 'b'])
    const delivered = [named, { ref: '5', text: 'continue', steered: true, ids: ['b'] }]
    expect(steerRows(state, [], both, delivered, 20).rows.map((row) => row.key)).toEqual(['a'])
    expect(state.delivered.get('5')).toBe('b')
  })

  it('does not take another device’s message with the same words for the one sent here', () => {
    const state = steerTracker<QueuedMessage>()
    const own = steer('mine', 'continue')
    const rows = steerRows(state, [own], [steer('theirs', 'continue')], [named], 0).rows
    expect(rows.map((row) => row.key)).toEqual(['mine', 'theirs'])
  })

  it('finds a delivered steer by id in history read again after a reconnect', () => {
    const state = steerTracker<QueuedMessage>()
    const delivered: SentRow = { ref: '3', text: 'continue', steered: true, ids: ['first', 'a'] }
    // Drawn with the message already among the rows it first saw.
    expect(steerRows(state, [steer('a', 'continue')], [], [delivered], 0).rows).toEqual([])
  })

  it('holds a queued message until its own copy arrives, not one with the same words', () => {
    const state = queueHandover()
    const queued: QueuedMessage = { id: 'b', text: 'continue', mode: 'queue' }
    queueRows(state, [queued], [named], 0)
    const other = [named, { text: 'continue', ids: ['a'] }]
    expect(queueRows(state, [], other, 10).rows).toEqual([queued])
    expect(queueRows(state, [], [...other, { text: 'continue', ids: ['b'] }], 20).rows).toEqual([])
  })
})
