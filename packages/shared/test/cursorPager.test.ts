import { describe, expect, it, vi } from 'vitest'
import { byPlace, CursorPager, PAGER_STEP, type PageEnd, type PagedHost, type Place } from '../src/cursorPager'

type Row = Place

/** Hosts whose lists are read by place, a page at a time. */
function hosts(lists: Record<string, Row[]>, first = 20) {
  const page = (id: string, after: Place | null, limit: number) => {
    const rest = lists[id]!.filter((row) => !after || byPlace(row, after) > 0).sort(byPlace)
    const items = rest.slice(0, limit)
    const last = items.at(-1)
    return { items, next: last && rest.length > limit ? { ...last, cursor: 'next' } : null }
  }
  const read = vi.fn(async (id: string, end: PageEnd, limit: number) => page(id, end, limit))
  const pager = new CursorPager<Row>((row) => row, read)
  const now = (away: string[] = []): PagedHost<Row>[] =>
    Object.keys(lists).map((id) => ({ id, away: away.includes(id), ...page(id, null, first) }))
  const shown = (from: PagedHost<Row>[]) => [...pager.view(from).items.values()].flat().sort(byPlace)
  return { pager, read, now, shown }
}
const rows = (name: string, count: number, every: number, from = 100_000): Row[] =>
  Array.from({ length: count }, (_, index) => ({ at: from - index * every, id: `${name}${index}` }))
const ids = (list: readonly Row[]) => list.map((row) => row.id)

describe('a list paged from several hosts', () => {
  it('adds the next rows below those shown, to the end, with none missed or repeated', async () => {
    const lists = { a: rows('a', 300, 7), b: rows('b', 90, 31), c: rows('c', 40, 1) }
    const { pager, now, shown } = hosts(lists)
    const held = now()
    let before = shown(held)
    while (pager.view(held).more) {
      await pager.more()
      const after = shown(held)
      expect(ids(after.slice(0, before.length))).toEqual(ids(before))
      expect(after.length).toBeGreaterThan(before.length)
      before = after
    }
    expect(ids(before)).toEqual(ids(Object.values(lists).flat().sort(byPlace)))
  })

  it('counts a double press once', async () => {
    const { pager, read, now } = hosts({ a: rows('a', 300, 1) })
    pager.view(now())
    await Promise.all([pager.more(), pager.more()])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('goes on without a host that is away or fails, and tries a failed one again', async () => {
    const { pager, read, now, shown } = hosts({ a: rows('a', 200, 2), b: rows('b', 200, 2), c: rows('c', 200, 2) })
    const held = now(['c'])
    shown(held)
    const answer = read.getMockImplementation()!
    read.mockImplementation(async (id, end, limit) => {
      if (id === 'b') throw new Error('connection lost')
      return answer(id, end, limit)
    })
    await pager.more()
    expect([...pager.failed]).toEqual([['b', 'connection lost']])
    const after = shown(held)
    expect(after.filter((row) => row.id.startsWith('a')).length).toBeGreaterThanOrEqual(PAGER_STEP)
    expect(after.filter((row) => row.id.startsWith('b'))).toHaveLength(20)
    expect(read.mock.calls.some(([id]) => id === 'c')).toBe(false)
    read.mockImplementation(answer)
    await pager.more()
    expect(pager.failed.size).toBe(0)
    expect(shown(held).filter((row) => row.id.startsWith('b')).length).toBeGreaterThan(20)
  })

  it('keeps what was read when the first page is read again, whatever moved to its top', async () => {
    const lists = { a: rows('a', 200, 1) }
    const { pager, now, shown } = hosts(lists)
    let held = now()
    shown(held)
    await pager.more()
    const before = shown(held)
    // One moved to the top and one is new; the first page ends higher than it did.
    lists.a = [{ at: 200_001, id: 'new' }, { at: 200_000, id: 'a30' }, ...lists.a.filter((row) => row.id !== 'a30')]
    held = now()
    expect(ids(shown(held))).toEqual(['new', 'a30', ...ids(before).filter((id) => id !== 'a30')])
  })

  it('drops rows that left the list on a refresh, down to where it had been read', async () => {
    const lists = { a: rows('a', 300, 1) }
    const { pager, now, shown } = hosts(lists)
    shown(now())
    await pager.more()
    lists.a = lists.a.filter((row) => row.id !== 'a40')
    const held = now()
    expect(ids(shown(held))).toContain('a40')
    await pager.refresh(held)
    const after = ids(shown(held))
    expect(after).not.toContain('a40')
    expect(after.length).toBeGreaterThanOrEqual(69)
  })

  it('starts again when the first page no longer reaches what was read', async () => {
    const lists = { a: rows('a', 200, 1) }
    const { pager, now, shown } = hosts(lists)
    shown(now())
    await pager.more()
    lists.a = [...rows('n', 60, 1, 300_000), ...lists.a]
    const held = now()
    expect(ids(shown(held))).toEqual(ids(lists.a.slice(0, 20)))
    await pager.more()
    expect(ids(shown(held))).toEqual(ids(lists.a.slice(0, 70)))
  })
})
