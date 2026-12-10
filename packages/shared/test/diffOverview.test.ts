import { describe, expect, it } from 'vitest'
import { adjacentChange, diffChanges, overviewMarks, overviewThumb, type OverviewRow } from '../src/review/diffOverview'

const ctx = (line: number): OverviewRow => ({ type: 'ctx', old: line, new: line })
const add = (line: number): OverviewRow => ({ type: 'add', new: line })
const del = (line: number): OverviewRow => ({ type: 'del', old: line })

describe('diff overview', () => {
  it('finds runs of changed rows with their lines and counts', () => {
    const rows = [ctx(1), del(2), add(2), add(3), ctx(4), { type: 'hunk' }, del(40), ctx(41)]
    expect(diffChanges(rows)).toEqual([
      { start: 1, end: 3, added: 2, removed: 1, firstLine: 2, lastLine: 3 },
      { start: 6, end: 6, added: 0, removed: 1, firstLine: 40, lastLine: 40 },
    ])
  })

  it('places marks by row and tones them by what the change does', () => {
    const rows = [
      ...Array.from({ length: 10 }, (_, i) => ctx(i + 1)),
      add(11),
      ...Array.from({ length: 9 }, () => ctx(0)),
    ]
    rows[2] = del(3)
    rows[15] = del(16)
    rows[16] = add(16)
    const marks = overviewMarks(diffChanges(rows), rows.length, 200)
    expect(marks.map((mark) => [mark.top, mark.bottom, mark.tone])).toEqual([
      [0.1, 0.15, 'remove'],
      [0.5, 0.55, 'add'],
      [0.75, 0.85, 'modify'],
    ])
  })

  it('merges marks drawn closer than the gap, so a long file stays bounded', () => {
    const rows: OverviewRow[] = []
    for (let i = 0; i < 5000; i++) rows.push(i % 10 === 0 ? add(i) : ctx(i))
    const changes = diffChanges(rows)
    expect(changes).toHaveLength(500)
    const marks = overviewMarks(changes, rows.length, 400)
    expect(marks.length).toBeLessThan(150)
    expect(marks.flatMap((mark) => mark.changes)).toEqual(changes.map((_, index) => index))
    for (let i = 1; i < marks.length; i++)
      expect((marks[i]!.top - marks[i - 1]!.bottom) * 400).toBeGreaterThanOrEqual(2)
    expect(marks.reduce((sum, mark) => sum + mark.added, 0)).toBe(500)
  })

  it('keeps a one-row change visible and inside the strip', () => {
    const rows = [...Array.from({ length: 999 }, (_, i) => ctx(i)), del(999)]
    const [mark] = overviewMarks(diffChanges(rows), rows.length, 100)
    expect(mark!.bottom).toBe(1)
    expect((mark!.bottom - mark!.top) * 100).toBeCloseTo(2)
  })

  it('steps to the next and previous change from the reader’s row', () => {
    const changes = diffChanges([ctx(1), add(2), ctx(3), ctx(4), del(5), ctx(6), add(7)])
    expect(adjacentChange(changes, 0, 'next')).toBe(0)
    expect(adjacentChange(changes, 1, 'next')).toBe(1)
    expect(adjacentChange(changes, 6, 'next')).toBe(-1)
    expect(adjacentChange(changes, 6, 'previous')).toBe(1)
    expect(adjacentChange(changes, 1, 'previous')).toBe(-1)
    expect(adjacentChange([], 0, 'next')).toBe(-1)
  })

  it('sizes the viewport thumb from the scroll position', () => {
    expect(overviewThumb(0, 500, 400)).toEqual({ top: 0, bottom: 1 })
    expect(overviewThumb(250, 250, 1000)).toEqual({ top: 0.25, bottom: 0.5 })
    expect(overviewThumb(900, 250, 1000)).toEqual({ top: 0.9, bottom: 1 })
  })
})
