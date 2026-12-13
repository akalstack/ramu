import { describe, expect, it } from 'vitest'
import type { QueuedMessage } from '../src/types/agent'
import { answerMessage } from '../src/chat/questions'
import {
  QUEUE_HANDOVER_MS,
  forgetQueued,
  inQueueTray,
  queueHandover,
  queueRows,
  type SentText,
} from '../src/chat/queueHandover'

const steer = (id: string, text: string): QueuedMessage => ({ id, text, mode: 'steer' })
const queued = (id: string, text: string): QueuedMessage => ({ id, text, mode: 'queue' })
const ids = (rows: QueuedMessage[]) => rows.map((row) => row.id)

describe('queueRows', () => {
  it('lists steers and queued messages together, in the host order', () => {
    const state = queueHandover()
    const { rows, waiting } = queueRows(state, [steer('a', 'Use the other file'), queued('b', 'Then test')], [], 0)
    expect(ids(rows)).toEqual(['a', 'b'])
    expect(waiting).toBe(false)
  })

  it('keeps a delivered row until its message is in the transcript, then drops it in the same render', () => {
    const state = queueHandover()
    const sent: SentText[] = [{ text: 'Start' }]
    queueRows(state, [steer('a', 'Use the other file')], sent, 0)
    // The host's queue reports it gone before the transcript has it: the row stays so nothing blinks.
    const between = queueRows(state, [], sent, 10)
    expect(ids(between.rows)).toEqual(['a'])
    expect(between.waiting).toBe(true)
    // Its message arrives: the row leaves in the render that draws the message.
    const arrived = queueRows(state, [], [...sent, { text: 'Use the other file', steered: true }], 20)
    expect(arrived.rows).toEqual([])
    expect(arrived.waiting).toBe(false)
  })

  it('is not fooled by an earlier message with the same words', () => {
    const state = queueHandover()
    const sent: SentText[] = [{ text: 'continue' }]
    queueRows(state, [queued('a', 'continue')], sent, 0)
    expect(ids(queueRows(state, [], sent, 10).rows)).toEqual(['a'])
  })

  it('finds a steer sent together with others inside the one message the turn took', () => {
    const state = queueHandover()
    queueRows(state, [steer('a', 'first'), steer('b', 'second')], [], 0)
    const { rows } = queueRows(state, [], [{ text: 'first\n\nsecond', steered: true }], 10)
    expect(rows).toEqual([])
  })

  it('lets go of a row whose message never shows after the hold', () => {
    const state = queueHandover()
    queueRows(state, [queued('a', 'Hello')], [], 0)
    queueRows(state, [], [], 10)
    expect(queueRows(state, [], [], 10 + QUEUE_HANDOVER_MS).rows).toEqual([])
  })

  it('drops a removed row at once', () => {
    const state = queueHandover()
    queueRows(state, [queued('a', 'Hello')], [], 0)
    forgetQueued(state, 'a')
    expect(queueRows(state, [], [], 1).rows).toEqual([])
  })

  it('shows each message once when a reconnect reports the same queue again', () => {
    const state = queueHandover()
    const queue = [queued('a', 'Hello'), steer('b', 'Look here')]
    queueRows(state, queue, [], 0)
    // The reconnect hands back the host's queue with the same ids: no row is doubled or held as leaving.
    const again = queueRows(
      state,
      queue.map((message) => ({ ...message })),
      [],
      50,
    )
    expect(ids(again.rows)).toEqual(['a', 'b'])
    expect(again.waiting).toBe(false)
  })

  it('shows nothing extra when a reconnect finds the message already delivered', () => {
    const state = queueHandover()
    queueRows(state, [queued('a', 'Hello')], [], 0)
    // While away the turn took it: the queue is empty and the transcript has it.
    expect(queueRows(state, [], [{ text: 'Hello' }], 5_000).rows).toEqual([])
  })
})

describe('inQueueTray', () => {
  it('keeps answers to the agent out of the tray, where their question card already reads as answered', () => {
    expect(inQueueTray(queued('a', 'Hello'))).toBe(true)
    expect(inQueueTray(steer('b', answerMessage('r1', [{ question: 'Which file?', answer: 'The other one' }])))).toBe(
      false,
    )
  })
})
