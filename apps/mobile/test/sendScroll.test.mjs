import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { phoneList } from './listHarness.mjs'

const HOOK = fileURLToPath(new URL('../src/components/sendScroll.ts', import.meta.url))
const ROW_RESIZE = fileURLToPath(new URL('../src/components/useRowResize.ts', import.meta.url))
const HOLD_ROW = fileURLToPath(new URL('../src/components/holdRow.ts', import.meta.url))
const BOX = 140
const LINE = 20
const SLACK = 26
const KEYS = 336

/**
 * A chat on the pretend iPhone of `listHarness`, set up as the thread's own list is, with Ramu's send. Every frame it
 * hands back says how far the conversation's end is from the message box: above zero a strip of nothing shows there,
 * below zero the end is hidden.
 */
async function chat(t, { rows: count = 30 } = {}) {
  let inset
  let busy = 0
  const phone = await phoneList({
    busy: () => busy,
    keyboardHeight: KEYS,
    slack: SLACK,
    box: () => inset?.value ?? BOX,
  })
  t.after(phone.close)
  const { h, React, View } = phone
  const { KeyboardAwareLegendList } = phone.load('@legendapp/list/keyboard')
  const { useSendScroll, FOLLOW_END_THRESHOLD } = phone.file(path.resolve(HOOK))
  const { useRowResize, RowKey, HoldRowContext } = phone.file(ROW_RESIZE)
  const { holdRow } = phone.file(HOLD_ROW)
  inset = phone.shared(BOX)
  const list = React.createRef()
  let send
  let rows = Array.from({ length: count }, (_, at) => ({
    id: `r${at}`,
    kind: at % 2 ? 'reply' : 'user',
    height: at % 2 ? 300 : 60,
  }))
  let open = false
  // What a row opens in itself, which the list hears of from its layout alone.
  const openers = new Map()
  const nodes = new Map()
  let control = 'foot'
  const Row = ({ item }) => {
    const [more, setMore] = React.useState(0)
    openers.set(item.id, setMore)
    useRowResize(more, more > 0, control)
    return h(View, { ref: (node) => nodes.set(item.id, node), style: { height: item.height + more } })
  }
  const hold = (key, opens, from) =>
    holdRow(
      list.current,
      rows.map((row) => row.id),
      key,
      opens,
      from,
    )
  let redraw
  function Screen() {
    const [, drawn] = React.useState(0)
    redraw = () => drawn((count) => count + 1)
    send = useSendScroll(list, { inset, keyboardHeight: open ? KEYS : 0, keyboardSlack: SLACK })
    const chatList = h(KeyboardAwareLegendList, {
      ref: list,
      data: rows,
      keyExtractor: (row) => row.id,
      getItemType: (row) => row.kind,
      renderItem: ({ item }) => h(RowKey.Provider, { value: item.id }, h(Row, { item })),
      estimatedItemSize: 260,
      drawDistance: 400,
      keyboardOffset: SLACK,
      keyboardLiftBehavior: 'whenAtEnd',
      contentInsetEndAdjustment: inset,
      maintainVisibleContentPosition: true,
      initialScrollAtEnd: true,
      alignItemsAtEnd: true,
      maintainScrollAtEnd: send.follow,
      freeze: send.freeze,
      maintainScrollAtEndThreshold: FOLLOW_END_THRESHOLD,
      contentContainerStyle: { padding: 16 },
      ListFooterComponent: h(View, { style: { height: 30 } }),
    })
    return h(HoldRowContext.Provider, { value: hold }, chatList)
  }
  const draw = () => phone.render(h(Screen))
  await draw()
  await phone.frames(40)
  const at = {
    phone,
    look: phone.look,
    frames: phone.frames,
    /** From now on JS hears of the keys this many frames late. */
    late: (frames) => (busy = frames),
    /** Opens the keyboard with `lines` more lines typed than one. */
    async type(lines = 0) {
      inset.set(BOX + lines * LINE)
      await phone.frames(5)
      await phone.turn(() => void phone.keyboard.show())
      open = true
      await draw()
      return phone.frames(30)
    },
    async readUp(by) {
      await phone.turn(() => list.current.scrollToOffset({ offset: phone.native.offset - by, animated: false }))
      await phone.frames(20)
    },
    /** Presses Send with `lines` more than one in the box; `row` is drawn together with that, as the screen draws it. */
    press: (lines = 0, row) =>
      phone.turn(() => {
        if (lines) send.boxShrinks(lines * LINE)
        send.toEnd()
        if (!row) return
        rows = [...rows, row]
        redraw()
      }),
    async change(next) {
      rows = next(rows)
      await draw()
    },
    grow(id, by, from = 'foot') {
      control = from
      return phone.turn(() => openers.get(id)(by))
    },
    place: (id) => phone.place(nodes.get(id)),
    addSent: (height = 60) => at.change((all) => [...all, { id: `sent-${all.length}`, kind: 'user', height }]),
  }
  return at
}

const steady = (frames) =>
  assert.deepEqual(
    frames.map((frame) => Math.round(frame.past)).filter((past) => past !== 0),
    [],
    'the end left the message box',
  )
/**
 * Sends, and says on every frame where the last row stands that was there before: down is positive. `then` are the rows
 * that come, each with the frames to wait before it, or `with` the send itself.
 */
async function sends(at, { lines = 0, then = [], last = 'r29', frames = 60 } = {}) {
  const seen = []
  const see = () => {
    const now = at.look()
    seen.push({ ...now, top: at.place(last).top + at.phone.native.offset - now.offset, came })
  }
  const wait = async (count) => {
    for (let frame = 0; frame < count; frame++) {
      await at.frames(1)
      see()
    }
  }
  let came = 0
  see()
  const together = then[0]?.[0] === 'with' ? then[0][1] : undefined
  came += together?.height ?? 0
  await at.press(lines, together)
  for (const [after, row] of then.slice(together ? 1 : 0)) {
    await wait(after)
    came += row.height
    await at.change((all) => [...all, row])
  }
  await wait(frames)
  return seen
}
/**
 * One movement: down with the keys and never up before, nothing empty over the box, and no more behind it than what came
 * (and `room`, for a box that got shorter in the same frame).
 */
function oneMovement(seen, room = 0) {
  const moves = seen.slice(1).map((frame, at) => ({ by: frame.top - seen[at].top, keys: seen[at].keyboard > 0 }))
  const turn = moves.findIndex(({ by, keys }) => keys && by < -0.5)
  assert.equal(turn, -1, `it went up on frame ${turn}: ${moves.map(({ by }) => Math.round(by))}`)
  // With the keys gone only rows still to come move it, up; it never turns back down.
  const after = moves.filter(({ keys }) => !keys).map(({ by }) => by)
  assert.ok(
    after.every((by) => by <= 0.5),
    `it went down again: ${after.map(Math.round)}`,
  )
  for (const [frame, { past, came }] of seen.entries()) {
    assert.ok(past < 0.5, `${Math.round(past)} points of nothing above the box on frame ${frame}`)
    assert.ok(past > -came - room - 0.5, `the conversation went ${Math.round(-past)} behind the box on frame ${frame}`)
  }
  assert.equal(Math.round(seen.at(-1).past), 0)
  assert.equal(seen.at(-1).keyboard, 0)
}
const sent = (height = 60) => ({ id: 'sent', kind: 'user', height })
const working = { id: 'working', kind: 'tool', height: 34 }
const thinking = { id: 'thinking', kind: 'tool', height: 34 }

// The keys take 16 frames to close.
for (const [name, { rows = 30, lines = 0, busy = 0 }] of Object.entries({
  'a long chat': {},
  'a chat as long as the screen': { rows: 5 },
  'a chat shorter than the screen': { rows: 2 },
  'a message of several lines': { lines: 4 },
  'several lines in a short chat': { rows: 2, lines: 4 },
  'a busy phone': { busy: 4 },
  'several lines on a busy phone': { lines: 4, busy: 4 },
}))
  for (const first of ['with', 0, 2, 8])
    test(`a send is one movement down with the keys, its row ${first === 'with' ? 'drawn with it' : `after ${first} frames`}: ${name}`, async (t) => {
      for (const next of [0, 1, 2, 4, 6, 9, 12, 14, 16, 18, 26])
        await t.test(`the reply's first rows ${next} frames later`, async (t) => {
          const at = await chat(t, { rows })
          await at.type(lines)
          at.late(busy)
          const then = [
            [first, sent()],
            [next, working],
            [1, thinking],
          ]
          oneMovement(await sends(at, { lines, then, last: `r${rows - 1}` }), lines * LINE)
          // And it follows the reply again.
          await at.change((all) => [...all, { id: 'reply', kind: 'reply', height: 80 }])
          await at.frames(3)
          assert.equal(Math.round(at.look().past), 0)
        })
    })

test('a thought that becomes a tool, and a tool a reply, while the keys close moves nothing else', async (t) => {
  const at = await chat(t)
  await at.type()
  const seen = await sends(at, {
    then: [
      [1, sent()],
      [1, thinking],
    ],
    frames: 6,
  })
  await at.change((all) => all.map((row) => (row.id === 'thinking' ? { ...row, kind: 'reply', height: 50 } : row)))
  for (let frame = 0; frame < 40; frame++) {
    const [now] = await at.frames(1)
    seen.push({ ...now, top: at.place('r29').top + at.phone.native.offset - now.offset, came: 110 })
  }
  oneMovement(seen)
})

test('a sent message taller than the keys waits for them and comes up once', async (t) => {
  const at = await chat(t)
  await at.type()
  const seen = await sends(at, {
    then: [
      [1, sent(600)],
      [2, working],
    ],
  })
  const moves = seen.slice(1).map((frame, index) => frame.top - seen[index].top)
  // The keys have moved for a frame or two before the list knows how tall it is.
  assert.ok(Math.max(...moves) < 25 && moves.filter((by) => by > 0.5).length < 3, `it went down: ${moves}`)
  assert.equal(moves.filter((by) => by < -0.5).length, 1)
  assert.ok(seen.every((frame) => frame.past < 0.5))
  assert.equal(Math.round(at.look().past), 0)
})

test('a reader far up goes to the end on send, then down with the keys', async (t) => {
  const at = await chat(t)
  await at.type()
  await at.readUp(3_000)
  await at.press()
  const frames = await at.frames(1)
  await at.addSent()
  frames.push(...(await at.frames(45)))
  const arrived = frames.findIndex((frame) => frame.past > -200)
  assert.ok(arrived >= 0 && arrived < 3, `at the end on frame ${arrived}`)
  const moves = frames.slice(arrived + 1).map((frame, index) => frame.offset - frames[arrived + index].offset)
  assert.ok(
    moves.every((by) => by < 0.5),
    `it turned: ${moves.map(Math.round)}`,
  )
  assert.ok(frames.every((frame) => frame.past < 0.5))
  assert.equal(Math.round(at.look().past), 0)
})

test('a turn that folds as the next begins ends at the box, with no more than a frame of a few empty points', async (t) => {
  const at = await chat(t)
  await at.type()
  await at.press()
  await at.change((all) => all.map((row) => (row.id === 'r29' ? { ...row, height: 50 } : row)))
  await at.addSent()
  const gaps = (await at.frames(45)).map((frame) => Math.round(frame.past)).filter((past) => past > 0)
  assert.ok(gaps.length < 2 && Math.max(0, ...gaps) < 20, `${gaps}`)
  assert.equal(Math.round(at.look().past), 0)
})

for (const lines of [0, 4])
  test(`with the keyboard away, a send lands on its row at once and stays: ${lines + 1} lines`, async (t) => {
    const at = await chat(t)
    await at.press(lines)
    await at.addSent()
    const frames = await at.frames(30)
    steady(frames)
    assert.equal(new Set(frames.map((frame) => frame.offset)).size, 1)
  })

test('a message sent while the agent works stays at the end as the reply grows', async (t) => {
  const at = await chat(t)
  await at.type()
  await at.press()
  await at.addSent()
  await at.frames(30)
  for (let grown = 1; grown < 8; grown++) {
    await at.change((all) => all.map((row, i) => (i === all.length - 1 ? { ...row, height: row.height + 24 } : row)))
    await at.frames(3)
    assert.equal(Math.round(at.look().past), 0)
  }
})

test('a message that adds no row still closes the keyboard, and the end stays', async (t) => {
  const at = await chat(t)
  await at.type()
  await at.press()
  steady(await at.frames(45))
  assert.equal(at.look().keyboard, 0)
})

test('a keyboard that comes back before it is gone leaves the conversation following its end', async (t) => {
  const at = await chat(t)
  await at.type()
  await at.press()
  await at.addSent()
  await at.frames(9)
  await at.phone.turn(() => void at.phone.keyboard.show())
  await at.frames(150)
  await at.change((all) => [...all, working])
  await at.frames(3)
  assert.equal(at.look().keyboard, KEYS)
  assert.equal(Math.round(at.look().past), 0)
})

test('without a send, the keyboard opens and closes with the end at the message box, in a short chat too', async (t) => {
  const at = await chat(t, { rows: 2 })
  steady(await at.type())
  await at.phone.turn(() => void at.phone.keyboard.hide())
  steady(await at.frames(30))
})

for (const rows of [2, 30])
  test(`the keyboard opened again after a send lifts the conversation as it did before: ${rows} rows`, async (t) => {
    const at = await chat(t, { rows })
    for (const lines of [0, 0, 4]) {
      steady((await at.type(lines)).slice(-5))
      await at.press(lines)
      await at.addSent(40)
      await at.frames(60)
      assert.equal(Math.round(at.look().past), 0)
    }
  })

/** Reads frame by frame where a row stands, from the first one after it changed. */
async function standsStill(at, id, expected, what) {
  for (let frame = 0; frame < 8; frame++) {
    const place = at.place(id)
    assert.deepEqual(place, expected, `${what}, frame ${frame}`)
    assert.equal(at.place(`r${Number(id.slice(1)) + 1}`).top, place.top + place.height, `${what}: the row below it`)
    await at.frames(1)
  }
}

test('a row opened further up grows down from where it stands, also while a reply streams, and closes to there', async (t) => {
  const at = await chat(t)
  await at.readUp(3_000)
  // A reply in the middle of the screen there.
  const { top } = at.place('r17')
  assert.ok(top > 0 && top < 500)
  await at.grow('r17', 700)
  await standsStill(at, 'r17', { top, height: 1_000 }, 'opened')
  for (const streamed of [60, 120]) {
    await at.change((all) => all.map((row, i) => (i === all.length - 1 ? { ...row, height: 300 + streamed } : row)))
    await standsStill(at, 'r17', { top, height: 1_000 }, `a reply ${streamed} longer`)
  }
  // All lines of its code, then a tool row closed again by its heading.
  await at.grow('r17', 2_400)
  await standsStill(at, 'r17', { top, height: 2_700 }, 'its code opened')
  await at.grow('r17', 0, 'head')
  await standsStill(at, 'r17', { top, height: 300 }, 'closed by its heading')
})

test('a row closed from its foot leaves what comes after it, and the control pressed, where they stand', async (t) => {
  const at = await chat(t)
  await at.readUp(3_000)
  await at.grow('r17', 2_400)
  await at.frames(4)
  // Down to its foot, where the control is.
  await at.readUp(at.place('r18').top * -1 + 400)
  const foot = at.place('r18').top
  assert.equal(foot, 400)
  await at.grow('r17', 0)
  await standsStill(at, 'r17', { top: foot - 300, height: 300 }, 'closed')
})

test('a message opened at the end of the conversation stays where it was, to read on from there', async (t) => {
  const at = await chat(t)
  const { top } = at.place('r29')
  await at.grow('r29', 900)
  for (let frame = 0; frame < 8; frame++) {
    assert.deepEqual(at.place('r29'), { top, height: 1_200 }, `frame ${frame}`)
    await at.frames(1)
  }
})
