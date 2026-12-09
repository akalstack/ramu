import { describe, expect, it } from 'vitest'
import { deliveryLines, deliveryOutcome, foldDeliveries } from '../src/chat/deliveryTimeline'
import { shownDone } from '../src/chat/threadDone'
import type { DeliveryEntry } from '../src/ship'
import type { AgentEvent } from '../src/types/agent'

const step = (deliveryId: string, entry: DeliveryEntry): AgentEvent => ({
  kind: 'delivery',
  deliveryId,
  entries: [entry],
})

describe('foldDeliveries', () => {
  it('shows each delivery as one card where it started, holding every later step in order', () => {
    const text: AgentEvent = { kind: 'text', text: 'Done.' }
    const events = [
      step('a', { step: 'requested', by: 'person', at: 1 }),
      step('a', { step: 'queued', position: 2, at: 2 }),
      text,
      step('a', { step: 'merging', at: 3 }),
      step('b', { step: 'queued', position: 1, again: true, at: 4 }),
    ]
    const folded = foldDeliveries(events)
    const first = folded.get(events[0]!)
    expect(first).toMatchObject({ kind: 'delivery', deliveryId: 'a' })
    expect(first!.entries.map((entry) => entry.step)).toEqual(['requested', 'queued', 'merging'])
    expect(folded.get(events[1]!)).toBeNull()
    expect(folded.get(events[3]!)).toBeNull()
    expect(folded.has(text)).toBe(false)
    expect(folded.get(events[4]!)!.entries).toHaveLength(1)
    // The stored event is left as it was, so folding again reads the same.
    expect((events[0] as Extract<AgentEvent, { kind: 'delivery' }>).entries).toHaveLength(1)
  })
})

describe('deliveryLines', () => {
  it('says who asked, the place in line, and keeps the step under way live', () => {
    const lines = deliveryLines([
      { step: 'requested', by: 'ramu-chat', at: 1 },
      { step: 'queued', position: 3, at: 2 },
      { step: 'merging', with: ['Header', 'Footer'], at: 3 },
      { step: 'checking', command: 'pnpm test', at: 4 },
    ])
    expect(lines).toEqual([
      { label: 'Ramu’s chat asked to deliver', state: 'done' },
      { label: 'In line · {0} ahead', values: { 0: 2 }, state: 'done' },
      { label: 'Merging main, with {0} other threads', values: { 0: 2 }, detail: 'Header\nFooter', state: 'done' },
      { label: 'Running {0}', values: { 0: 'pnpm test' }, state: 'live' },
    ])
  })

  it('reads a check as its result once it ended, then the landing and the move to Done', () => {
    const entries: DeliveryEntry[] = [
      { step: 'requested', by: 'auto', at: 1 },
      { step: 'checking', command: 'pnpm test', at: 2 },
      { step: 'check', command: 'pnpm test', ok: true, at: 3 },
      { step: 'landing', at: 4 },
      { step: 'landed', branch: 'main', commit: '8ecc67fc1bb6', pushed: true, at: 5 },
      { step: 'done', at: 6 },
    ]
    expect(deliveryOutcome(entries)).toBe('landed')
    expect(deliveryLines(entries).map((line) => [line.label, line.values, line.state])).toEqual([
      ['Goal verified, so Ramu is delivering', undefined, 'done'],
      ['{0} passed', { 0: 'pnpm test' }, 'done'],
      ['Landing on main', undefined, 'done'],
      ['Landed on {0} as {1}, pushed', { 0: 'main', 1: '8ecc67f' }, 'done'],
      ['Moved to Done', undefined, 'done'],
    ])
  })

  it('shows a failing check with its log and a hand-back with the conflicted files, and nothing live after', () => {
    const failed: DeliveryEntry[] = [
      { step: 'checking', command: 'pnpm test', at: 1 },
      { step: 'check', command: 'pnpm test', ok: false, output: 'FAIL a.test.ts', at: 2 },
      { step: 'returned', reason: 'checks', command: 'pnpm test', at: 3 },
    ]
    expect(deliveryOutcome(failed)).toBe('returned')
    expect(deliveryLines(failed)).toEqual([
      { label: '{0} failed', values: { 0: 'pnpm test' }, state: 'failed', detail: 'FAIL a.test.ts' },
      { label: '{0} failed, handed back to the thread', values: { 0: 'pnpm test' }, state: 'failed' },
    ])
    const conflict: DeliveryEntry[] = [
      { step: 'merging', at: 1 },
      { step: 'returned', reason: 'conflict', files: ['a.ts', 'b.ts'], at: 2 },
    ]
    expect(deliveryLines(conflict).at(-1)).toEqual({
      label: 'Conflicts with main, handed back to the thread',
      state: 'failed',
      detail: 'a.ts\nb.ts',
    })
    expect(deliveryLines(conflict)[0]!.state).toBe('done')
    expect(deliveryOutcome([{ step: 'blocked', reason: 'main moved', at: 1 }])).toBe('blocked')
  })
})

describe('shownDone', () => {
  it('keeps a thread that is still delivering out of Done, even when it was marked done', () => {
    expect(shownDone({ doneAt: 5 })).toBe(true)
    expect(shownDone({ doneAt: 5, delivery: null })).toBe(true)
    expect(shownDone({ doneAt: 5, delivery: { position: 1, state: 'landing', step: 'checking' } })).toBe(false)
    expect(shownDone({ doneAt: 5, delivery: { position: 2, state: 'queued' } })).toBe(false)
    expect(shownDone({ doneAt: null })).toBe(false)
  })
})
