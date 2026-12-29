import { expect, it } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import {
  rowType,
  sentRowKey,
  transcriptOpening,
  turnRowKey,
  withStatusRow,
} from '../src/views/agent/lib/transcriptRows'
import { awayFromEnd, gestured, newFollowIntent, scrolled } from '../src/views/agent/lib/followIntent'

const rows = [{ key: 'turn:1' }, { key: 'turn:2' }, { key: 'status:' }]

it('opens a thread at its end unless it was left higher up', () => {
  expect(transcriptOpening(rows, undefined)).toEqual({ end: true })
  expect(transcriptOpening(rows, { stick: true, anchor: { key: 'turn:1', offset: 40 } })).toEqual({ end: true })
  expect(transcriptOpening(rows, { stick: false })).toEqual({ end: true })
})

it('reopens on the row it was left on, scrolled as far past its top', () => {
  expect(transcriptOpening(rows, { stick: false, anchor: { key: 'turn:2', offset: 120 } })).toEqual({
    end: false,
    index: 1,
    viewOffset: -120,
  })
})

it('opens on the earliest drawn turn when the turn it was left on is in an earlier page', () => {
  expect(transcriptOpening(rows, { stick: false, anchor: { key: 'turn:0', offset: 10 } })).toEqual({
    end: false,
    index: 0,
    viewOffset: 0,
  })
  // A message on its way is gone once it lands; it was at the end.
  expect(transcriptOpening(rows, { stick: false, anchor: { key: 'pending-submission:a', offset: 0 } })).toEqual({
    end: true,
  })
})

it('offers the way back to the end only once the reader let go and is away from it', () => {
  const intent = newFollowIntent(1000)
  expect(awayFromEnd(intent, 400)).toBe(false)
  gestured(intent, -40, 0)
  expect(awayFromEnd(intent, 4)).toBe(false)
  expect(awayFromEnd(intent, 400)).toBe(true)
  scrolled(intent, 1400, 0, 0)
  expect(awayFromEnd(intent, 0)).toBe(false)
})

it('names a turn by its message on the host, so earlier history loading above does not rename it', () => {
  const event: AgentEvent = { kind: 'user', text: 'Hello' }
  const sequences = new Map([[event, 42]])
  const user = { kind: 'event' as const, event }
  expect(turnRowKey({ key: 0, user, items: [] }, sequences)).toBe('turn:42')
  expect(turnRowKey({ key: 17, user, items: [] }, sequences)).toBe('turn:42')
  // Work with no message of its own is named by its first step, and one not numbered yet cannot clash with either.
  expect(turnRowKey({ key: 3, user: null, items: [user] }, sequences)).toBe('turn:42')
  expect(turnRowKey({ key: 42, user, items: [] }, new Map())).toBe('turn:at:42')
})

it('gives each sent message a size estimate of its own, since its row grows into a whole turn', () => {
  expect(rowType('turn:1')).toBe(rowType('turn:2'))
  expect(rowType('pending-submission:a')).not.toBe(rowType('pending-submission:b'))
})

it('names a message’s row by its id from the send through every reading of the thread', () => {
  const event = { kind: 'user', text: 'Hi', messageId: 'a' } as const
  const user = { kind: 'event' as const, event, index: 0 }
  const sent = sentRowKey('a')
  expect(turnRowKey({ key: 0, user, items: [] }, new Map([[event, 42]]))).toBe(sent)
  // Another history: another place and sequence, the same row.
  expect(turnRowKey({ key: 9, user, items: [] }, new Map())).toBe(sent)
  // Its own size estimate while it was sent from here; a row only read shares the turns' one.
  expect(rowType(sent)).not.toBe(rowType('turn:1'))
  expect(rowType('turn:message:elsewhere')).toBe(rowType('turn:1'))
})

it('keeps the status line in its place between a turn ending and a queued message starting the next', () => {
  const row = (key: string) => ({ key, render: () => key })
  const idle = () => 'idle'
  const keys = (list: { key: string }[]) => list.map((entry) => entry.key)
  const working = withStatusRow([row('turn:1')], () => 'Working', idle)
  const between = withStatusRow([row('turn:1')], null, idle)
  expect(keys(between)).toEqual(keys(working))
  expect(working.at(-1)!.render()).toBe('Working')
  expect(between.at(-1)!.render()).toBe('idle')
  // It knows whether the row above left its foot to it.
  const line = (openEnd: boolean) => (openEnd ? 'in the foot' : 'under it')
  expect(
    withStatusRow([{ ...row('turn:1'), openEnd: true }], line, idle)
      .at(-1)!
      .render(),
  ).toBe('in the foot')
  expect(
    withStatusRow([row('turn:1')], line, idle)
      .at(-1)!
      .render(),
  ).toBe('under it')
  // A thread with nothing to draw still reads as empty.
  expect(withStatusRow([], null, idle)).toEqual([])
})
