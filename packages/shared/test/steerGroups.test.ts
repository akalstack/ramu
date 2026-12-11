import { describe, expect, it } from 'vitest'
import { steerGroups } from '../src/chat/steerGroups'
import type { QueuedMessage } from '../src/types/agent'

const steer = (id: string, text: string, extra: Partial<QueuedMessage> = {}): QueuedMessage => ({
  id,
  text,
  mode: 'steer',
  ...extra,
})
const from = (taskId: string) => ({ kind: 'thread-message' as const, taskId, title: taskId })

describe('steerGroups', () => {
  it('shows several steers in a row from the person as one message, joined as the host sends them', () => {
    const [group, ...rest] = steerGroups([steer('a', 'first'), steer('b', 'second'), steer('c', '  ')])
    expect(rest).toEqual([])
    expect(group!.message).toMatchObject({ id: 'a', text: 'first\n\nsecond' })
    expect(group!.parts.map((part) => part.id)).toEqual(['a', 'b', 'c'])
  })

  it('keeps one steer as it is', () => {
    const only = steer('a', 'first')
    expect(steerGroups([only])).toEqual([{ message: only, parts: [only] }])
  })

  it('keeps different senders apart', () => {
    const groups = steerGroups([
      steer('a', 'mine'),
      steer('b', 'theirs', { from: from('t1') }),
      steer('c', 'theirs too', { from: from('t1') }),
      steer('d', 'another', { from: from('t2') }),
    ])
    expect(groups.map((group) => group.parts.map((part) => part.id))).toEqual([['a'], ['b', 'c'], ['d']])
  })

  it('leaves a steer being edited or sent, and answers to questions, as their own items', () => {
    const groups = steerGroups([
      steer('a', 'one'),
      steer('b', 'two', { held: true }),
      steer('c', 'three'),
      steer('d', 'four', { sending: true }),
    ])
    expect(groups.map((group) => group.parts.map((part) => part.id))).toEqual([['a'], ['b'], ['c'], ['d']])
  })

  it('shows each attached file once', () => {
    const file = { id: 'f', name: 'a.png' } as never
    const [group] = steerGroups([
      steer('a', 'one', { attachments: [file] }),
      steer('b', 'two', { attachments: [file] }),
    ])
    expect(group!.message.attachments).toEqual([file])
  })
})
