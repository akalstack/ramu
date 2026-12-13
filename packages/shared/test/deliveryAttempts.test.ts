import { describe, expect, it } from 'vitest'
import { deliveryAttempts } from '../src/chat/deliveryAttempts'
import type { DeliveryEntry } from '../src/ship'

const fix = { taskId: 'fix', title: 'Fix login' }
const docs = { taskId: 'docs', title: 'Docs' }
const theme = { taskId: 'theme', title: 'Theme' }
const install = 'pnpm install && pnpm test'

describe('deliveryAttempts', () => {
  it('keeps a delivery with one try as one unlabelled group, as old entries without tries read', () => {
    const entries: DeliveryEntry[] = [
      { step: 'requested', by: 'person', at: 1 },
      { step: 'queued', position: 1, at: 2 },
      { step: 'merging', at: 3 },
      { step: 'checking', command: install, at: 4 },
    ]
    const attempts = deliveryAttempts(entries)
    expect(attempts).toHaveLength(1)
    expect(attempts[0]!.label).toBeNull()
    expect(attempts[0]!.outcome).toBeNull()
    expect(attempts[0]!.lines.at(-1)).toMatchObject({ state: 'live' })
    // A first try marked by the host reads the same.
    const marked = deliveryAttempts(
      entries.map((entry, index) => (index === 2 ? { ...entry, newTry: { threads: [fix] } } : entry)),
    )
    expect(marked).toHaveLength(1)
    expect(marked[0]!.label).toBeNull()
  })

  it('groups the steps of each try, collapses finished ones to how they ended and leaves only the newest open', () => {
    const entries: DeliveryEntry[] = [
      { step: 'requested', by: 'person', at: 1 },
      { step: 'queued', position: 1, at: 2 },
      {
        step: 'merging',
        with: ['Docs', 'Theme'],
        others: [docs, theme],
        at: 3,
        newTry: { threads: [fix, docs, theme] },
      },
      { step: 'checking', command: install, at: 4 },
      { step: 'check', command: install, ok: false, output: 'FAIL', at: 5 },
      { step: 'bisecting', at: 6 },
      { step: 'checking', command: install, at: 7, newTry: { threads: [fix], bisecting: true } },
      { step: 'check', command: install, ok: true, at: 8 },
      { step: 'checking', command: install, at: 9, newTry: { threads: [fix, docs], bisecting: true } },
      { step: 'check', command: install, ok: false, output: 'FAIL', at: 10 },
      { step: 'merging', at: 11, newTry: { threads: [fix] } },
      { step: 'checking', command: install, at: 12 },
    ]
    const attempts = deliveryAttempts(entries)
    expect(attempts.map((attempt) => attempt.label)).toEqual([
      { label: 'Together' },
      { label: '{0} alone', values: { 0: 'Fix login' } },
      { label: 'With {0} threads', values: { 0: 2 } },
      { label: '{0} alone', values: { 0: 'Fix login' } },
    ])
    // Asking and joining the line belong to the first try.
    expect(attempts[0]!.lines[0]).toMatchObject({ step: 'requested', state: 'done' })
    expect(attempts.map((attempt) => attempt.outcome && [attempt.outcome.label, attempt.outcome.state])).toEqual([
      ['Installing dependencies or checks failed', 'failed'],
      ['Installed dependencies and ran checks', 'done'],
      ['Installing dependencies or checks failed', 'failed'],
      null,
    ])
    // Finished tries have nothing live; the newest try's step under way is.
    expect(
      attempts
        .slice(0, -1)
        .flatMap((attempt) => attempt.lines)
        .some((line) => line.state === 'live'),
    ).toBe(false)
    expect(attempts.at(-1)!.lines.at(-1)).toMatchObject({
      state: 'live',
      label: 'Installing dependencies and running checks',
    })
  })

  it('keeps an earlier landing noted before tries were marked as a try of its own', () => {
    const attempts = deliveryAttempts([
      { step: 'merging', at: 1 },
      { step: 'check', command: 'pnpm test', ok: false, at: 2 },
      { step: 'returned', reason: 'checks', command: 'pnpm test', at: 3 },
      { step: 'retried', at: 4 },
      { step: 'merging', at: 5, newTry: { threads: [fix] } },
    ])
    expect(attempts.map((attempt) => attempt.label?.label)).toEqual(['Earlier tries', '{0} alone'])
    expect(attempts[0]!.outcome).toMatchObject({ label: 'Checks failed, handed back to the thread', state: 'failed' })
  })
})
