import { describe, expect, it } from 'vitest'
import { blockIndex, movedOn, toBlocks } from '../src/views/agent/lib/blocks'
import { questionStatesOf } from '../src/views/agent/lib/derive'
import { questionState } from '@ramu/shared/chat/questions'
import type { AgentEvent } from '@ramu/shared/types'

describe('transcript blocks', () => {
  it('shows a delivery as one card where it started, holding every later step so it updates in place', () => {
    const step = (deliveryId: string, entry: object): AgentEvent =>
      ({ kind: 'delivery', deliveryId, entries: [entry] }) as AgentEvent
    const blocks = toBlocks([
      { kind: 'user', text: 'Ship it' },
      step('d1', { step: 'requested', by: 'person', at: 1 }),
      { kind: 'text', text: 'Committed.' },
      step('d1', { step: 'queued', position: 1, at: 2 }),
      step('d1', { step: 'checking', command: 'pnpm test', at: 3 }),
    ] as AgentEvent[])
    const kinds = blocks.map((block) => (block.kind === 'event' ? block.event.kind : block.kind))
    expect(kinds).toEqual(['user', 'delivery', 'text'])
    const card = blocks[1]!.kind === 'event' ? blocks[1]!.event : null
    expect(card && card.kind === 'delivery' && card.entries.map((entry) => entry.step)).toEqual([
      'requested',
      'queued',
      'checking',
    ])
  })

  it("drops Ramu's own /compact message, leaving its automatic compaction divider", () => {
    const blocks = toBlocks([
      { kind: 'user', text: 'Fix the build' },
      { kind: 'result', text: 'Done', isError: false, costUsd: null },
      {
        kind: 'user',
        text: '/compact',
        from: { kind: 'ramu', title: 'Compacted this idle thread', asked: true, compaction: true },
      },
      { kind: 'compaction', state: 'started', automatic: true },
      { kind: 'compaction', state: 'completed', automatic: true, beforeTokens: 288_000, afterTokens: 18_000 },
      { kind: 'user', text: '/compact' },
    ] as AgentEvent[])
    expect(
      blocks.map((block) =>
        block.kind === 'event' ? [block.event.kind, 'text' in block.event ? block.event.text : ''] : [block.kind],
      ),
    ).toEqual([
      ['user', 'Fix the build'],
      ['result', 'Done'],
      ['compaction', ''],
      ['user', '/compact'],
    ])
  })

  it('shows the reason a turn failed once, in its error card, not as a reply too', () => {
    const reason = "Claude Code can't use your Claude subscription, usually because a payment is past due"
    const blocks = toBlocks([
      { kind: 'user', text: 'Go' },
      { kind: 'text', text: reason },
      { kind: 'result', isError: true, text: reason, costUsd: null },
    ] as AgentEvent[])
    expect(blocks.map((block) => (block.kind === 'event' ? block.event.kind : block.kind))).toEqual(['user', 'result'])
  })

  it('keeps the same error from each automatic try at a limit as one card', () => {
    const tryAgain = (n: number): AgentEvent[] => [
      { kind: 'error', message: 'Claude usage limit reached.', at: n } as AgentEvent,
      {
        kind: 'provider-wait',
        retryAt: 10_000,
        updatedAt: n,
        guessed: false,
        provider: 'claude-code',
      } as AgentEvent,
    ]
    const blocks = toBlocks([...tryAgain(1), ...tryAgain(2), ...tryAgain(3)])
    const errors = blocks.filter((block) => block.kind === 'event' && block.event.kind === 'error')
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ repeats: 3 })
  })

  it('gives bookkeeping events no row, so repeated limit retries leave no blank space', () => {
    const wait = (updatedAt: number): AgentEvent => ({
      kind: 'provider-wait',
      retryAt: 2_000,
      updatedAt,
      guessed: false,
      provider: 'claude-code',
      accountId: 'default',
      at: updatedAt,
    })
    const events: AgentEvent[] = [
      { kind: 'user', text: 'hi', at: 1 },
      { kind: 'error', message: 'Claude usage limit reached.', at: 2 },
      wait(3),
      wait(4),
      { kind: 'queue', messages: [], paused: false, at: 5 },
      wait(6),
    ]
    expect(toBlocks(events).map((block) => (block.kind === 'event' ? block.event.kind : block.kind))).toEqual([
      'user',
      'error',
    ])
  })

  it('opens an older transcript with an ability call, drawing nothing for the ability row', () => {
    const events = [
      { kind: 'user', text: 'Make a hero image', at: 1 },
      {
        kind: 'ability',
        call: {
          id: 'c',
          ability: 'image_generation',
          tool: 'generate_image',
          status: 'done',
          summary: 'A hero image.',
        },
        at: 2,
      },
    ] as unknown as AgentEvent[]
    const blocks = toBlocks(events)
    expect(blocks.map((block) => (block.kind === 'event' ? block.event.kind : block.kind))).toEqual(['user', 'ability'])
  })

  it('shows the same error back to back once, with its count, and keeps different ones apart', () => {
    const events: AgentEvent[] = [
      { kind: 'user', text: 'hi', at: 1 },
      { kind: 'error', message: 'Overloaded', at: 2 },
      { kind: 'state', state: 'failed', at: 3 },
      { kind: 'error', message: 'Overloaded', at: 4 },
      { kind: 'error', message: 'Overloaded', at: 5 },
      { kind: 'error', message: 'Invalid key', at: 6 },
      { kind: 'text', text: 'Back again', at: 7 },
      { kind: 'error', message: 'Overloaded', at: 8 },
    ]
    const blocks = toBlocks(events)
    expect(
      blocks.map((block) =>
        block.kind === 'event' ? [block.event.kind, block.event.at, block.repeats ?? 1] : [block.kind],
      ),
    ).toEqual([
      ['user', 1, 1],
      // The first keeps its place, so the row on screen stays put while repeats arrive.
      ['error', 2, 3],
      ['error', 6, 1],
      ['text', 7, 1],
      ['error', 8, 1],
    ])
  })

  it('folds a thread resuming after restarts with nothing between them', () => {
    const blocks = toBlocks([
      { kind: 'recovery', state: 'resumed', at: 1 },
      { kind: 'recovery', state: 'resumed', at: 2 },
      { kind: 'user', text: 'hi', at: 3 },
      { kind: 'recovery', state: 'resumed', at: 4 },
    ])
    expect(blocks.map((block) => (block.kind === 'event' ? (block.repeats ?? 1) : 0))).toEqual([2, 1, 1])
  })
})

describe('block positions', () => {
  const events = [
    { kind: 'user', text: 'Go' },
    { kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'ls' },
    { kind: 'tool-use', toolUseId: 'b', name: 'Bash', summary: 'pwd' },
    { kind: 'text', text: 'Done' },
    { kind: 'error', message: 'Failed' },
  ] as AgentEvent[]

  it('finds each block, and part of a tool group by its first call, as it is in its own list', () => {
    const blocks = toBlocks(events)
    expect(blocks.map((block) => blockIndex(block, blocks))).toEqual([0, 1, 2, 3])
    const group = blocks[1]!
    expect(group.kind === 'tools' && blockIndex({ kind: 'tools', tools: group.tools.slice(1) }, blocks)).toBe(1)
    const longer = toBlocks([{ kind: 'user', text: 'Earlier' }, ...events])
    expect(blockIndex(longer.at(-1)!, longer)).toBe(4)
    expect(blockIndex(longer[0]!, blocks)).toBe(-1)
  })

  it('knows whether the work moved on after a block', () => {
    const blocks = toBlocks(events)
    expect(blocks.map((_, index) => movedOn(index, blocks))).toEqual([true, true, false, false])
    expect(movedOn(0, toBlocks([events[4]!]))).toBe(false)
  })
})

it('reads every question’s answers in one pass as it would each alone', () => {
  const events = [
    { kind: 'question', requestId: 'one', questions: [] },
    { kind: 'question-state', requestId: 'one', answers: { a: 'Yes' }, drafts: { b: 'Ma' }, waiting: true },
    { kind: 'elicitation', requestId: 'two' },
    { kind: 'question-state', requestId: 'one', answers: { b: 'Maybe' }, drafts: {}, reason: 'Late' },
    { kind: 'question-state', requestId: 'unasked', answers: { a: 'No' } },
    { kind: 'request-resolved', requestId: 'two', outcome: 'declined' },
    { kind: 'question', requestId: 'three', questions: [] },
    { kind: 'request-resolved', requestId: 'one', outcome: 'answered' },
  ] as unknown as AgentEvent[]
  const states = questionStatesOf(events)
  expect([...states.keys()]).toEqual(['one', 'two', 'three'])
  for (const [id, state] of states) expect(state).toEqual(questionState(events, id))
  expect(states.get('one')).toMatchObject({
    answers: { a: 'Yes', b: 'Maybe' },
    drafts: {},
    waiting: false,
    reason: 'Late',
    outcome: 'answered',
  })
  expect(states.get('two')).toMatchObject({ outcome: 'declined', waiting: false })
  expect(states.get('three')).not.toHaveProperty('outcome')
})
