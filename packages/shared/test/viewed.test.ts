import { expect, it } from 'vitest'
import {
  changeViewed,
  changeViewedKey,
  createViewedList,
  diffSignature,
  withViewedMarks,
  type ViewedHost,
} from '../src/review/viewed'

const file = (patch: string | null) => ({ patch, additions: 1, deletions: 0, status: 'modified' as const })
const change = (newContent: string) => ({
  id: 'f1',
  status: 'modified' as const,
  oldContent: 'a',
  newContent,
})

it('gives the same diff the same fingerprint and a changed one another, so a tick is for what was read', () => {
  expect(diffSignature(file('@@ -1 +1,2 @@\n a\n+b'))).toBe(diffSignature(file('@@ -1 +1,2 @@\n a\n+b')))
  expect(diffSignature(file('@@ -1 +1,2 @@\n a\n+b'))).not.toBe(diffSignature(file('@@ -1 +1,2 @@\n a\n+c')))
  expect(diffSignature(file(null))).toBe(diffSignature(file(null)))
  expect(diffSignature({ ...file(null), status: 'renamed' })).not.toBe(diffSignature(file(null)))
})

it('unticks a run file that changed, and keeps older ticks made by file id', () => {
  const marks = new Set([changeViewedKey(change('b'))])
  expect(changeViewed(marks, change('b'))).toBe(true)
  expect(changeViewed(marks, change('c'))).toBe(false)
  expect(changeViewed(new Set(['f1']), change('c'))).toBe(true)
  expect(withViewedMarks(['f1', 'f2\nx'], ['f1\ny'], false)).toEqual(['f2\nx'])
  expect(withViewedMarks(['f1\nx'], ['f1\ny'], true)).toEqual(['f1\ny'])
})

it('keeps run ticks by saved hashes, so they survive the host dropping old contents', () => {
  const saved = { ...change('b'), oldHash: 'o', newHash: 'n' }
  expect(changeViewedKey({ ...saved, oldContent: '', newContent: '' })).toBe(changeViewedKey(saved))
})

function setup(own: string[] = [], reachable = true) {
  let kept: string[] = []
  let device = own
  const state = { reachable }
  const host: ViewedHost = {
    read: async () => {
      if (!state.reachable) throw new Error('offline')
      return kept
    },
    write: async (marks, viewed) => {
      if (!state.reachable) throw new Error('offline')
      kept = withViewedMarks(kept, marks, viewed)
    },
  }
  const list = createViewedList(host, { get: () => device, set: (marks) => (device = marks) })
  return { list, state, kept: () => kept, device: () => device }
}

it('hands ticks this device held over to the host', async () => {
  const { list, kept, device } = setup(['a\n1'])
  expect([...list.marks()]).toEqual(['a\n1'])
  await list.load()
  expect(kept()).toEqual(['a\n1'])
  expect(device()).toEqual([])
  expect([...list.marks()]).toEqual(['a\n1'])
})

it('keeps a tick on the device while the host cannot take it, and shows it at once', async () => {
  const { list, state, kept, device } = setup([], false)
  const sent = list.mark('a\n1', true)
  expect(list.marks().has('a\n1')).toBe(true)
  await sent
  expect(device()).toEqual(['a\n1'])
  state.reachable = true
  await list.load()
  expect(kept()).toEqual(['a\n1'])
  await list.mark('a\n1', false)
  expect(kept()).toEqual([])
  expect(list.marks().size).toBe(0)
})
