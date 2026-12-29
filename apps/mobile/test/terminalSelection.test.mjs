import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { terminalBlockAt, terminalRowsText } from '../../../packages/shared/src/workspace/terminalBlocks.ts'
import { terminalLinkAt } from '../../../packages/shared/src/workspace/terminalLinks.ts'
import { terminalHtml } from '../src/assets/terminal.ts'
import { appModule } from './tsModule.mjs'

const { terminalHoldMessage, terminalSelectionMessage } = appModule('runtime/terminalSelection.ts')

const CELL = { width: 10, height: 20 }

/** A stub of the parts of xterm the selection driver uses: 20 columns, rows on screen from `viewportY`. */
function surface(
  lines,
  {
    viewportY = 0,
    rows = lines.length,
    blockRanges = [],
    cursorX = -2,
    cursorY = -1,
    type = 'normal',
    wrapped = [],
  } = {},
) {
  const cols = 20
  const text = lines.map((line) => line.padEnd(cols))
  const listeners = { message: [], pointerdown: [] }
  const posted = []
  const hooks = { selectionChange: [] }
  let range = null
  const marks = []
  const frames = []
  let now = 0
  /** Draws one frame, `ms` after the last. */
  const frame = (ms = 100) => {
    now += ms
    for (const run of frames.splice(0)) run(now)
  }
  const active = {
    type,
    viewportY,
    baseY: 0,
    cursorX,
    cursorY,
    get length() {
      return text.length
    },
    getLine: (row) =>
      text[row] === undefined
        ? undefined
        : {
            isWrapped: wrapped.includes(row),
            translateToString: (trim, from = 0, to = cols) => {
              const part = text[row].slice(from, to)
              return trim ? part.trimEnd() : part
            },
          },
  }
  const term = {
    cols,
    rows,
    element: {
      querySelector: () => ({
        getBoundingClientRect: () => ({ left: 0, top: 0, width: cols * CELL.width, height: rows * CELL.height }),
      }),
    },
    buffer: { active },
    registerMarker(offset) {
      const mark = {
        line: active.baseY + active.cursorY + offset,
        isDisposed: false,
        dispose: () => (mark.isDisposed = true),
      }
      marks.push(mark)
      return mark
    },
    select(col, row, length) {
      range = { col, row, length }
      hooks.selectionChange.forEach((hook) => hook())
    },
    clearSelection() {
      range = null
      hooks.selectionChange.forEach((hook) => hook())
    },
    hasSelection: () => !!range,
    scrollLines(count) {
      active.viewportY = Math.max(0, Math.min(text.length - rows, active.viewportY + count))
    },
    onRender: (hook) => (hooks.render = hook),
    onScroll() {},
    onResize() {},
    onSelectionChange: (hook) => hooks.selectionChange.push(hook),
  }
  const blocks = { blocks: () => blockRanges }
  const target = {
    addEventListener: (type, listener) => (listeners[type] ??= []).push(listener),
  }
  const context = { window: target, document: target, JSON, requestAnimationFrame: (run) => frames.push(run) }
  vm.runInNewContext(readFileSync(new URL('../scripts/terminal-select.js', import.meta.url), 'utf8'), context)
  const driver = context.installTerminalSelect(
    term,
    (value) => posted.push(JSON.parse(JSON.stringify(value))),
    blocks,
    terminalBlockAt,
    terminalLinkAt,
    terminalRowsText,
  )
  return {
    driver,
    text,
    /** Something was printed: the page draws again. */
    draw() {
      hooks.render()
      frame()
    },
    frame,
    range: () => range,
    /** The oldest rows leave a full buffer, and everything kept moves up with it, as in xterm. */
    trim(count) {
      text.splice(0, count)
      for (const mark of marks) if ((mark.line -= count) < 0) mark.isDisposed = true
      if (range) range.row -= count
      hooks.render()
      frame()
    },
    press: (type) => listeners[type].forEach((listener) => listener({})),
    posted,
    last: () => posted.at(-1),
    send: (value) => listeners.message.forEach((listener) => listener({ data: JSON.stringify(value) })),
    touch: () => listeners.pointerdown.forEach((listener) => listener({})),
    /** The middle of a cell, in the page's pixels. */
    at: (col, row) => [col * CELL.width + CELL.width / 2, row * CELL.height + CELL.height / 2],
  }
}

test('a long press selects the whole path or word under the finger, and the phone gets where its ends are', () => {
  const view = surface(['$ cat /tmp/a.txt', 'hello world'])
  view.driver.holdAt(...view.at(9, 0))
  assert.deepEqual(view.last(), {
    kind: 'selection',
    active: true,
    text: '/tmp/a.txt',
    start: { x: 60, y: 0 },
    end: { x: 160, y: 0 },
    lineHeight: 20,
    dragging: false,
    visible: true,
    link: { kind: 'path', text: '/tmp/a.txt' },
    block: false,
  })
  view.driver.holdAt(...view.at(1, 1))
  assert.equal(view.last().text, 'hello')
  assert.equal(view.last().link, null)
})

test('a hold on an empty place asks for the menu there, and says whether a command can be copied', () => {
  const view = surface(['$ ls', ''])
  view.driver.holdAt(...view.at(10, 1))
  assert.deepEqual(view.posted, [{ kind: 'hold-menu', active: true, x: 105, y: 30, command: false }])
  view.touch()
  assert.deepEqual(view.last(), { kind: 'hold-menu', active: false })
  const ran = surface(['$ ls', ''], { blockRanges: [{ start: 0, end: 0 }] })
  ran.driver.holdAt(...ran.at(10, 1))
  assert.equal(ran.last().command, true)
})

test('the prompt the shell waits at counts as an empty place; what is typed after it, and older prompts, are words', () => {
  const view = surface(['me@mac ~ % ls', 'me@mac ~ % git log'], { cursorY: 1 })
  view.driver.holdAt(...view.at(2, 1))
  assert.equal(view.last().kind, 'hold-menu')
  view.driver.holdAt(...view.at(12, 1))
  assert.equal(view.last().text, 'git')
  view.driver.holdAt(...view.at(2, 0))
  assert.equal(view.last().text, 'me@mac')
  // A full-screen program has no prompt.
  const vim = surface(['a % b'], { cursorY: 0, type: 'alternate' })
  vim.driver.holdAt(...vim.at(0, 0))
  assert.equal(vim.last().text, 'a')
})

test('a drag steers from an empty place, the prompt and the cursor, and selects from any other text', () => {
  const view = surface(['output here', 'me@mac ~ % git log', ''], { cursorX: 18, cursorY: 1 })
  const steers = (col, row) => view.driver.holdAt(...view.at(col, row))
  assert.equal(steers(15, 0), true)
  assert.equal(steers(10, 2), true)
  assert.equal(steers(2, 1), true)
  assert.equal(steers(19, 1), true)
  // The last letter typed is right beside the cursor: the word is selected, and a drag steers instead.
  assert.equal(steers(17, 1), true)
  assert.equal(view.last().text, 'log')
  view.driver.clear()
  assert.equal(view.last().active, false)
  assert.equal(steers(12, 1), false)
  assert.equal(view.last().text, 'git')
  assert.equal(steers(2, 0), false)
})

test('a hold on a link selects all of it, until the handles change it', () => {
  const view = surface(['see https://a.dev.'])
  view.driver.holdAt(...view.at(8, 0))
  assert.equal(view.last().text, 'https://a.dev')
  assert.deepEqual(view.last().link, { kind: 'url', text: 'https://a.dev' })
  view.send({ kind: 'selection-grab', handle: 'end' })
  view.send({ kind: 'selection-move', handle: 'end', x: 90, y: 10 })
  assert.equal(view.last().link, null)
})

test('a selection stays on its text while output pushes it up, and closes once the text is gone', () => {
  const view = surface(['old', 'one two', 'end'], { cursorY: 2 })
  view.driver.holdAt(...view.at(5, 1))
  view.text.push('more'.padEnd(20))
  view.draw()
  assert.equal(view.last().active, true)
  view.trim(1)
  assert.equal(view.last().text, 'two')
  assert.equal(view.last().start.y, 0)
  view.trim(1)
  assert.deepEqual(view.last(), { kind: 'selection', active: false })
  // Overwritten in place, as by clear or a full-screen program.
  const redrawn = surface(['one two'], { cursorY: 0 })
  redrawn.driver.holdAt(...redrawn.at(5, 0))
  redrawn.text[0] = ''.padEnd(20)
  redrawn.draw()
  assert.deepEqual(redrawn.last(), { kind: 'selection', active: false })
})

test('new output leaves the menu open; typing, a key or a paste closes it', () => {
  for (const close of [
    (view) => view.press('beforeinput'),
    (view) => view.send({ kind: 'key', key: 'up' }),
    (view) => view.send({ kind: 'paste', data: 'x' }),
  ]) {
    const view = surface(['', ''])
    view.driver.holdAt(...view.at(3, 1))
    view.draw()
    assert.equal(view.last().active, true)
    close(view)
    assert.deepEqual(view.last(), { kind: 'hold-menu', active: false })
  }
})

test('dragging a handle stretches the selection across rows, and past the other end the two swap', () => {
  const view = surface(['one two', 'three four'])
  const drag = (x, y) => {
    view.send({ kind: 'selection-grab', handle: 'end' })
    view.send({ kind: 'selection-move', handle: 'end', x, y })
    assert.equal(view.last().dragging, true)
    view.send({ kind: 'selection-drop' })
    assert.equal(view.last().dragging, false)
    return view.last().text
  }
  view.driver.holdAt(...view.at(4, 0))
  assert.equal(view.last().text, 'two')
  // The end handle to just after "three".
  assert.equal(drag(50, 30), 'two\nthree')
  // The end handle dragged before the start: it becomes the start, and the old start the end.
  view.send({ kind: 'selection-grab', handle: 'end' })
  view.send({ kind: 'selection-move', handle: 'end', x: 0, y: 10 })
  assert.deepEqual(view.range(), { col: 0, row: 0, length: 5 })
  // The finger keeps its handle after the swap: dragging on measures from the same fixed end.
  view.send({ kind: 'selection-move', handle: 'end', x: 20, y: 10 })
  view.send({ kind: 'selection-drop' })
  assert.equal(view.last().text, 'ne t')
})

test('dragging on from the held word selects by character over several lines, down and up, and hides the menu', () => {
  const view = surface(['first line', 'one two three', 'last line'])
  view.driver.holdAt(...view.at(5, 1))
  assert.equal(view.last().text, 'two')
  assert.equal(view.last().dragging, false)
  // A finger that only trembles leaves the menu up.
  const [x, y] = view.at(5, 1)
  view.driver.dragTo(x + 3, y - 3)
  assert.equal(view.last().dragging, false)
  view.driver.dragTo(...view.at(2, 2))
  assert.equal(view.last().dragging, true)
  view.driver.drop()
  assert.equal(view.last().text, 'two three\nlas')
  assert.equal(view.last().dragging, false)
  view.driver.holdAt(...view.at(5, 1))
  view.driver.dragTo(...view.at(6, 0))
  view.driver.drop()
  assert.equal(view.last().text, 'line\none two')
  // Nothing was sent to the shell.
  assert.ok(view.posted.every((message) => message.kind === 'selection'))
})

test('a drag that stays at the bottom or top scrolls and keeps selecting, until the finger lifts', () => {
  const lines = Array.from({ length: 12 }, (_, row) => `row${row}`)
  const view = surface(lines, { viewportY: 4, rows: 4 })
  view.driver.holdAt(...view.at(0, 1))
  view.driver.dragTo(...view.at(3, 3))
  view.frame()
  view.frame()
  view.driver.drop()
  view.frame()
  view.frame()
  assert.equal(view.last().text, ['row5', 'row6', 'row7', 'row8', 'row9'].join('\n'))
  const up = surface(lines, { viewportY: 4, rows: 4 })
  up.driver.holdAt(...up.at(0, 2))
  up.driver.dragTo(...up.at(0, 0))
  up.frame()
  up.driver.drop()
  assert.equal(up.last().text, ['row3', 'row4', 'row5', 'row6'].join('\n'))
  // Along the first row there is nothing to scroll to.
  const along = surface(lines, { viewportY: 4, rows: 4 })
  along.driver.holdAt(...along.at(0, 0))
  along.driver.dragTo(...along.at(10, 0))
  along.frame()
  along.driver.drop()
  assert.equal(along.last().start.y, 0)
  assert.equal(along.last().text, 'row4')
})

test('a line the terminal wrapped is copied as one, with its own spaces and none at the end', () => {
  const view = surface(['echo one two three  ', 'four five', 'next'], { wrapped: [1] })
  view.send({ kind: 'selection-all' })
  assert.equal(view.last().text, 'echo one two three  four five\nnext')
  // A word that runs over the edge is one word.
  const word = surface(['a ' + 'x'.repeat(18), 'yy z'], { wrapped: [1] })
  word.driver.holdAt(...word.at(0, 1))
  assert.equal(word.last().text, 'x'.repeat(18) + 'yy')
})

test('a tap anywhere, or Copy asking for it, lets the selection go', () => {
  const view = surface(['echo hi'])
  view.driver.holdAt(...view.at(1, 0))
  view.touch()
  assert.deepEqual(view.last(), { kind: 'selection', active: false })
  view.driver.holdAt(...view.at(1, 0))
  view.send({ kind: 'selection-clear' })
  assert.deepEqual(view.last(), { kind: 'selection', active: false })
})

test('Select command takes the command the selection is in, with its output', () => {
  const view = surface(['$ make', 'building', 'built', '$ ls'], {
    blockRanges: [
      { start: 0, end: 2 },
      { start: 3, end: 3 },
    ],
  })
  view.driver.holdAt(...view.at(2, 1))
  assert.equal(view.last().block, true)
  view.send({ kind: 'selection-block' })
  const selected = view.last()
  assert.equal(selected.text, '$ make\nbuilding\nbuilt')
  assert.equal(selected.block, false)
})

test('an end scrolled out of view has no handle', () => {
  const view = surface(['first', 'second', 'third'], { viewportY: 1, rows: 2 })
  view.send({ kind: 'selection-all' })
  assert.equal(view.last().start, null)
  assert.deepEqual(view.last().end, { x: 200, y: 20 })
})

test("only a well-formed report reaches the phone's handles", () => {
  const report = { kind: 'selection', active: true, text: 'ls', start: { x: 1, y: 2 }, end: null, lineHeight: 18 }
  assert.deepEqual(terminalSelectionMessage(report), {
    text: 'ls',
    start: { x: 1, y: 2 },
    end: null,
    lineHeight: 18,
    dragging: false,
    block: false,
    visible: true,
    link: null,
  })
  const link = { kind: 'url', text: 'https://a.dev' }
  assert.deepEqual(terminalSelectionMessage({ ...report, link }).link, link)
  assert.equal(terminalSelectionMessage({ ...report, link: { kind: 'script', text: 'x' } }).link, null)
  assert.deepEqual(terminalHoldMessage({ kind: 'hold-menu', active: true, x: 1, y: 2, command: true }), {
    x: 1,
    y: 2,
    command: true,
  })
  assert.equal(terminalHoldMessage({ kind: 'hold-menu', active: false }), null)
  assert.equal(terminalHoldMessage({ kind: 'hold-menu', active: true, x: 'a', y: 2 }), undefined)
  assert.equal(terminalHoldMessage(report), undefined)
  assert.equal(terminalSelectionMessage({ kind: 'selection', active: false }), null)
  assert.equal(terminalSelectionMessage({ ...report, text: '   ' }), null)
  // A handle dragged over nothing keeps its place under the finger.
  assert.equal(terminalSelectionMessage({ ...report, text: '', dragging: true }).dragging, true)
  assert.equal(terminalSelectionMessage({ ...report, lineHeight: 0 }), undefined)
  assert.equal(terminalSelectionMessage({ ...report, text: 3 }), undefined)
  assert.equal(terminalSelectionMessage({ kind: 'input', data: 'x' }), undefined)
  assert.equal(terminalSelectionMessage(null), undefined)
})

test('the generated terminal bundle selects while the finger is held', () => {
  const script = terminalHtml.slice(terminalHtml.indexOf('<script>') + 8, terminalHtml.lastIndexOf('</script>'))
  assert.doesNotThrow(() => new Function(script))
  assert.match(
    script,
    /installTerminalSelect\(term,post,blocks,blocksModule\.terminalBlockAt,linksModule\.terminalLinkAt,blocksModule\.terminalRowsText\)/,
  )
  assert.match(
    script,
    /textHoldMs\(navigator\.userAgent\),.*,selecting,new gestureModule\.TerminalGesture\(\),pressKey\)/,
  )
})
