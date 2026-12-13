import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changesItem, withChangeCards } from '../src/runtime/changeCards.ts'

const file = (id, path, oldContent, newContent, extra = {}) => ({
  id,
  repoId: 'r',
  repoName: 'repo',
  path,
  status: 'modified',
  binary: false,
  oldContent,
  newContent,
  ...extra,
})
const review = (id, endSeq, files, extra = {}) => ({
  id,
  taskId: 't',
  sessionId: 's',
  createdAt: 0,
  state: 'ready',
  error: null,
  files,
  comments: [],
  aiState: 'idle',
  aiSummary: null,
  startSeq: endSeq - 5,
  endSeq,
  ...extra,
})

test('a review card totals each file, counting lines from snapshots when the host sent none', () => {
  const card = changesItem([
    review('a', 10, [
      file('f1', 'src/a.ts', 'x\ny', 'x\nz\nw'),
      file('f2', 'b.md', '', '', { addedLines: 4, removedLines: 1 }),
      file('f3', 'logo.png', '', '', { binary: true }),
    ]),
  ])
  assert.deepEqual(card.files, [
    { id: 'f1', reviewId: 'a', path: 'src/a.ts', additions: 2, deletions: 1, binary: false },
    { id: 'f2', reviewId: 'a', path: 'b.md', additions: 4, deletions: 1, binary: false },
    { id: 'f3', reviewId: 'a', path: 'logo.png', additions: 0, deletions: 0, binary: true },
  ])
  assert.equal(card.additions, 6)
  assert.equal(card.deletions, 2)
  assert.equal(card.undone, false)
})

test('cards end the turn they recorded and skip other sessions, unfinished and empty reviews', () => {
  const items = [
    { kind: 'user', id: 'u1', text: 'one', at: 0, seq: 1 },
    { kind: 'text', id: 't1', text: 'done' },
    { kind: 'user', id: 'u2', text: 'two', at: 0, seq: 20 },
    { kind: 'text', id: 't2', text: 'done' },
  ]
  const placed = withChangeCards(
    items,
    [
      review('late', 30, [file('x', 'x.ts', 'a', 'b')]),
      review('early', 10, [file('y', 'y.ts', 'a', 'b')]),
      review('other', 10, [file('z', 'z.ts', 'a', 'b')], { sessionId: 'elsewhere' }),
      review('recording', 10, [file('w', 'w.ts', 'a', 'b')], { state: 'recording' }),
      review('empty', 10, []),
    ],
    's',
  )
  assert.deepEqual(
    placed.map((item) => item.id),
    ['u1', 't1', 'changes-early', 'u2', 't2', 'changes-late'],
  )
  assert.equal(withChangeCards(items, [], 's'), items)
})

test('reviews that end the same turn share one card, each file once, opening in the newest review that changed it', () => {
  const items = [
    { kind: 'user', id: 'u1', text: 'one', at: 0, seq: 1 },
    { kind: 'text', id: 't1', text: 'done' },
  ]
  const placed = withChangeCards(
    items,
    [
      review('second', 20, [
        file('b2', 'b.ts', '', '', { addedLines: 8, removedLines: 8 }),
        file('c', 'c.ts', 'a', 'b'),
      ]),
      review(
        'first',
        10,
        [file('a', 'a.ts', 'a', 'b'), file('b1', 'b.ts', '', '', { addedLines: 2, removedLines: 11 })],
        {
          undoFileIds: ['a', 'b1'],
        },
      ),
    ],
    's',
  )
  assert.deepEqual(
    placed.map((item) => item.id),
    ['u1', 't1', 'changes-second'],
  )
  const card = placed[2]
  assert.equal(card.reviewId, 'second')
  assert.deepEqual(
    card.files.map((entry) => [entry.path, entry.reviewId, entry.id, entry.additions, entry.deletions]),
    [
      ['a.ts', 'first', 'a', 1, 1],
      ['b.ts', 'second', 'b2', 10, 19],
      ['c.ts', 'second', 'c', 1, 1],
    ],
  )
  assert.equal(card.undone, false)
})

test('the last turn’s card waits until the thread stops working', () => {
  const items = [
    { kind: 'user', id: 'u1', text: 'one', at: 0, seq: 1 },
    { kind: 'text', id: 't1', text: 'done' },
    { kind: 'user', id: 'u2', text: 'two', at: 0, seq: 20 },
    { kind: 'text', id: 't2', text: 'still going' },
  ]
  const reviews = [
    review('early', 10, [file('y', 'y.ts', 'a', 'b')]),
    review('late', 30, [file('x', 'x.ts', 'a', 'b')]),
  ]
  assert.deepEqual(
    withChangeCards(items, reviews, 's', true).map((item) => item.id),
    ['u1', 't1', 'changes-early', 'u2', 't2'],
  )
  assert.deepEqual(withChangeCards(items, reviews, 's', false).at(-1).id, 'changes-late')
})

test('many reviews on a long thread land where reading each one against every row put them', () => {
  // As each review was placed before: the first message numbered after it, the cards inserted from the end.
  const reference = (items, reviews, working) => {
    const slots = new Map()
    for (const one of reviews) {
      const next = items.findIndex((item) => item.kind === 'user' && item.seq !== undefined && item.seq > one.endSeq)
      if (next < 0 && working) continue
      const at = next < 0 ? items.length : next
      slots.set(at, [...(slots.get(at) ?? []), one])
    }
    const out = [...items]
    for (const [at, turn] of [...slots].sort((a, b) => b[0] - a[0])) out.splice(at, 0, changesItem(turn))
    return out
  }
  let state = 3
  const pick = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32
  for (let round = 0; round < 40; round++) {
    const items = []
    let seq = 0
    for (let n = 0; n < 200; n++) {
      seq += 1 + Math.floor(pick() * 4)
      const r = pick()
      // Messages out of order and without a number happen too: a steer moved under the turn it went to, a row from here.
      items.push(
        r < 0.15
          ? { kind: 'user', id: `u${n}`, text: 'go', seq: pick() < 0.1 ? seq - 30 : seq }
          : r < 0.2
            ? { kind: 'user', id: `u${n}`, text: 'go' }
            : { kind: 'text', id: `x${n}`, text: 'ok' },
      )
    }
    const reviews = Array.from({ length: 1 + Math.floor(pick() * 30) }, (_, n) =>
      review(`r${n}`, Math.floor(pick() * (seq + 20)), [file(`f${n}`, `src/${n}.ts`, 'a', 'b')]),
    )
    for (const working of [false, true])
      assert.deepEqual(withChangeCards(items, reviews, 's', working), reference(items, reviews, working))
  }
})
