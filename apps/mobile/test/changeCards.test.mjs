import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Runtime modules import their siblings without an extension, as the app's bundler resolves them.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && !context.parentURL?.includes('/node_modules/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { changesItem, withChangeCards: placeCards } = await import('../src/runtime/changeCards.ts')

const withChangeCards = (items, reviews, sessionId, working = false) =>
  placeCards(items, reviews, sessionId, working, items)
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
  startSeq: 0,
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
    { kind: 'text', id: 't1', text: 'done', seq: 2 },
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
    { kind: 'text', id: 't1', text: 'done', seq: 2 },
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
    { kind: 'text', id: 't1', text: 'done', seq: 2 },
    { kind: 'user', id: 'u2', text: 'two', at: 0, seq: 20 },
    { kind: 'text', id: 't2', text: 'still going', seq: 21 },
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

test('many reviews on a long thread land where reading each one against every row puts them', () => {
  // The last turn with an event of the run each review recorded, read one row at a time.
  const reference = (items, reviews, working) => {
    const starts = items.flatMap((item, at) => (at === 0 || item.kind === 'user' ? [at] : []))
    const slots = new Map()
    for (const one of reviews) {
      const turn = starts.findLastIndex((from, n) =>
        items.slice(from, starts[n + 1]).some((item) => item.seq > 0 && item.seq <= one.endSeq),
      )
      const at = turn < 0 ? undefined : (starts[turn + 1] ?? items.length)
      if (at === undefined || (at === items.length && working)) continue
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
            : { kind: 'text', id: `x${n}`, text: 'ok', seq },
      )
    }
    const reviews = Array.from({ length: 1 + Math.floor(pick() * 30) }, (_, n) =>
      review(`r${n}`, Math.floor(pick() * (seq + 20)), [file(`f${n}`, `src/${n}.ts`, 'a', 'b')]),
    )
    for (const working of [false, true])
      assert.deepEqual(withChangeCards(items, reviews, 's', working), reference(items, reviews, working))
  }
})

test('changes of a conversation that was cleared are not counted under the newest message', () => {
  const items = [
    { kind: 'user', id: 'event-1', text: 'one', at: 0, seq: 1 },
    { kind: 'text', id: 'event-2', text: 'done', seq: 2 },
  ]
  const stale = Array.from({ length: 3 }, (_, at) =>
    review(`old-${at}`, 800 + at * 10, [file(`f${at}`, `f${at}.ts`, 'a', 'b')], { startSeq: 790 + at * 10 }),
  )
  assert.equal(withChangeCards(items, stale, 's'), items)
  assert.equal(withChangeCards(items, [review('cut', 0, stale[0].files)], 's'), items)
})
