import { describe, expect, it, vi } from 'vitest'
import { readTranscriptChanges, type TranscriptChanges } from '../src/transcriptChanges'

const row = (seq: number) => ({ seq, event: { kind: 'text', text: String(seq) } as never })
const answer = (cursor: number, seqs: number[], extra: Partial<TranscriptChanges> = {}): TranscriptChanges => ({
  reset: false,
  cursor,
  lastSeq: 9,
  revision: 1,
  events: seqs.map(row),
  ...extra,
})

describe('readTranscriptChanges', () => {
  it('joins the parts of a long catch-up, each asked from where the last ended', async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(answer(20, [1, 2], { more: true }))
      .mockResolvedValueOnce(answer(40, [3, 2], { more: true }))
      .mockResolvedValueOnce(answer(55, [4]))
    const result = await readTranscriptChanges(read, 5)
    expect(read.mock.calls).toEqual([
      [5, 0],
      [20, 0],
      [40, 0],
    ])
    expect(result).toMatchObject({ reset: false, cursor: 55 })
    expect(result.events.map((entry) => entry.seq)).toEqual([1, 2, 3, 2, 4])
    expect(result.more).toBeUndefined()
  })

  it('takes a snapshot that arrives midway instead of the parts before it', async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(answer(20, [1], { more: true }))
      .mockResolvedValueOnce(answer(60, [1, 2, 3], { reset: true }))
    const result = await readTranscriptChanges(read, 5)
    expect(result.reset).toBe(true)
    expect(result.events.map((entry) => entry.seq)).toEqual([1, 2, 3])
  })

  it('reads on when the snapshot that arrives midway is itself in parts', async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(answer(20, [1], { more: true }))
      .mockResolvedValueOnce(answer(60, [1, 2], { reset: true, more: true, after: 2 }))
      .mockResolvedValueOnce(answer(61, [3, 4], { more: true, after: 4 }))
      .mockResolvedValueOnce(answer(62, [5]))
    const result = await readTranscriptChanges(read, 5)
    expect(read.mock.calls).toEqual([
      [5, 0],
      [20, 0],
      [60, 2],
      [60, 4],
    ])
    expect(result).toMatchObject({ reset: true, cursor: 60 })
    expect(result.events.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5])
  })

  it('reports a failure as it is', async () => {
    const read = vi.fn(async () => {
      throw new Error('That thread no longer exists')
    })
    await expect(readTranscriptChanges(read, 5)).rejects.toThrow('no longer exists')
  })

  it('gathers a snapshot sent in parts and keeps the cursor of its first part', async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(answer(70, [1, 2], { reset: true, more: true, after: 2 }))
      .mockResolvedValueOnce(answer(75, [3, 4], { more: true, after: 4 }))
      .mockResolvedValueOnce(answer(80, [5]))
    const result = await readTranscriptChanges(read, 0)
    expect(read.mock.calls).toEqual([
      [0, 0],
      [70, 2],
      [70, 4],
    ])
    expect(result).toMatchObject({ reset: true, cursor: 70 })
    expect(result.events.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5])
  })
})
