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
  function Screen() {
    const sentRows = React.useRef(0)
    sentRows.current = rows.filter((row) => row.kind === 'user').length
    send = useSendScroll(list, { inset, keyboardHeight: open ? KEYS : 0, keyboardSlack: SLACK }, sentRows)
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
    /** Presses Send with `lines` more than one in the box. */
    press: (lines = 0) =>
      phone.turn(() => {
        if (lines) send.boxShrinks(lines * LINE)
        send.toEnd()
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
/** The one movement a send makes once its row is there: down with the keys, never up and never back. */
const oneMovement = (frames) => {
  const moves = frames.slice(1).map((frame, at) => frame.offset - frames[at].offset)
  assert.ok(
    moves.every((move) => move <= 0.01),
    `it turned back: ${moves.map(Math.round)}`,
  )
}

const cases = {
  'a long chat': {},
  'a chat shorter than the screen': { rows: 2 },
  'a message of several lines': { lines: 4 },
  'a sent message taller than what the keys leave free': { height: 600 },
  'a reader far up': { up: 3_000 },
  'a turn that folds as the next begins': { fold: 250 },
  'a row that reaches the list two frames late': { late: 2 },
}
for (const [name, { rows, lines = 0, height, up, fold, late }] of Object.entries(cases))
  test(`with the keyboard open, a send holds the end at the message box on every frame: ${name}`, async (t) => {
    const at = await chat(t, { rows })
    steady(await at.type(lines))
    if (up) await at.readUp(up)
    await at.press(lines)
    if (late) steady(await at.frames(late))
    if (fold)
      await at.change((all) =>
        all.map((row, i) => (i === all.length - 1 ? { ...row, height: row.height - fold } : row)),
      )
    await at.addSent(height)
    const frames = await at.frames(45)
    steady(frames)
    oneMovement(frames)
    assert.equal(at.look().keyboard, 0)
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

/** The turn's own rows, as they come after a send: its status line, then a thought. */
const turnRow = (at, id) => at.change((all) => [...all, { id, kind: 'tool', height: 34 }])
// The keyboard starts to close a few frames after Send, and takes 16 more.
for (const wait of [0, 1, 2, 3, 4, 5, 8, 14, 18, 20, 24])
  for (const [name, { lines = 0, busy = 0 }] of Object.entries({
    'a short message': {},
    'a message of several lines': { lines: 4 },
    'a busy phone': { busy: 4 },
  }))
    test(`the turn's rows ${wait} frames after the sent one leave nothing above the box: ${name}`, async (t) => {
      const at = await chat(t)
      await at.type(lines)
      at.late(busy)
      await at.press(lines)
      await at.addSent()
      const frames = await at.frames(wait)
      await turnRow(at, 'working')
      frames.push(...(await at.frames(1)))
      await turnRow(at, 'thinking')
      frames.push(...(await at.frames(45)))
      const gaps = frames.map((frame) => Math.round(frame.past)).filter((past) => past > 0)
      assert.deepEqual(gaps, [], 'nothing stood above the message box')
      // Only what came last may still be under the box while the keys go down, never the conversation itself.
      assert.ok(Math.min(...frames.map((frame) => frame.past)) > -70, 'the conversation went down behind the box')
      oneMovement(frames.filter((frame) => frame.keyboard > 0 && frame.keyboard < KEYS))
      assert.equal(Math.round(at.look().past), 0)
      assert.equal(at.look().keyboard, 0)
      // And it follows the reply again.
      await turnRow(at, 'reply')
      await at.frames(3)
      assert.equal(Math.round(at.look().past), 0)
    })

test('a keyboard that comes back before it is gone leaves the conversation following its end', async (t) => {
  const at = await chat(t)
  await at.type()
  await at.press()
  await at.addSent()
  await at.frames(9)
  await at.phone.turn(() => void at.phone.keyboard.show())
  await at.frames(80)
  await turnRow(at, 'working')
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
