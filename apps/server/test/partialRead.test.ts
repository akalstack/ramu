import { expect, it } from 'vitest'
import { FollowedReads, PartialRead } from '../src/background/partialRead'

const started = () => new PartialRead<{ id: string; rows: number }>((entry) => entry.id)
const revisionOf = (next: string | null) => Number(next!.split(':')[1])

it('answers with what has arrived, then only with what changed since', async () => {
  const read = started()
  read.set({ id: 'a', rows: 1 })
  read.set({ id: 'b', rows: 0 })
  const first = await read.part(0)
  expect(first.entries.map((entry) => entry.id)).toEqual(['a', 'b'])
  const waiting = read.part(revisionOf(first.next))
  const b = { id: 'b', rows: 4 }
  read.set(b)
  const second = await waiting
  expect(second.entries).toEqual([b])
  expect(second.order).toEqual(['a', 'b'])
  read.finish([b])
  // `a` is gone, and nothing is sent twice.
  expect(await read.part(revisionOf(second.next))).toEqual({ order: ['b'], entries: [], next: null })
})

it('passes a failure to whoever follows it', async () => {
  const read = started()
  const waiting = read.part(0)
  read.fail(new Error('offline'))
  await expect(waiting).rejects.toThrow('offline')
})

it('finds a read by the part it gave, and nothing for one from before a restart', () => {
  const reads = new FollowedReads<{ id: string; rows: number }>()
  const read = started()
  reads.add(read, new Promise(() => {}))
  expect(reads.find(`${read.id}:3`)).toEqual({ read, revision: 3 })
  expect(reads.find('gone:3')).toBeNull()
  expect(reads.find(`${read.id}:x`)).toBeNull()
})
