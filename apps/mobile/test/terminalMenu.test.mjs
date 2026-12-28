import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { entryWidth, MENU_MARGIN, MENU_ROW, menuActions, menuAnchor, menuBar, menuLabel, menuPlace, pasteStep } =
  appModule('runtime/terminalMenu')
const { terminalBlockCommand } = appModule('runtime/terminalCopy')

const AREA = { width: 390, height: 300 }
const all = { paste: 'on', addScreen: true }
const selection = (extra = {}) => ({
  selection: {
    text: 'word',
    start: { x: 100, y: 100 },
    end: { x: 140, y: 100 },
    lineHeight: 20,
    block: true,
    visible: true,
    link: null,
    ...extra,
  },
})
const menu = (x, y, command = true) => ({ menu: { x, y, command } })
/** The bar's words and the ones behind ⋯, as an English phone 390 wide shows them. */
const drawn = (held, can = all, room = AREA.width - MENU_MARGIN * 2) => {
  const { bar, more } = menuBar(
    menuActions(held, can).map((action) => ({ action, width: entryWidth(menuLabel(action, false), 14) })),
    room,
  )
  return { bar: bar.map(({ action }) => action), more: more.map(({ action }) => action) }
}

test('a word, an empty place and a link each lead with their own actions, the rest behind ⋯', () => {
  assert.deepEqual(drawn(selection()), {
    bar: ['copy', 'paste', 'select-command'],
    more: ['select-all', 'add-screen', 'copy-screen'],
  })
  assert.deepEqual(drawn(menu(50, 50)), {
    bar: ['paste', 'select-all', 'copy-command'],
    more: ['add-screen', 'copy-screen'],
  })
  assert.deepEqual(drawn(selection({ link: { kind: 'url', text: 'https://a.dev' } })).bar, [
    'open-link',
    'copy-link',
    'paste',
  ])
  assert.equal(menuLabel('open-link', true), 'Open file')
  assert.equal(menuLabel('copy-link', true), 'Copy path')
})

test('a phone that may only look has no Paste; an ended shell keeps its place for a gray one', () => {
  assert.ok(!menuActions(menu(1, 1), { paste: 'none', addScreen: false }).includes('paste'))
  assert.equal(menuActions(menu(1, 1), { paste: 'off', addScreen: false })[0], 'paste')
  // Two actions need no ⋯.
  assert.deepEqual(drawn(menu(1, 1, false), { paste: 'none', addScreen: false }), {
    bar: ['select-all', 'copy-screen'],
    more: [],
  })
})

test('the bar never holds more than its width or four entries, and loses no action', () => {
  for (const held of [selection(), menu(1, 1), selection({ link: { kind: 'url', text: 'https://a.dev' } })])
    for (const room of [100, 200, 304, 374, 900]) {
      const { bar, more } = menuBar(
        menuActions(held, all).map((action) => ({ action, width: entryWidth(menuLabel(action, false), 18) })),
        room,
      )
      assert.ok(bar.length + (more.length ? 1 : 0) <= 4)
      assert.ok(bar.reduce((sum, { width }) => sum + width, more.length ? MENU_ROW : 0) <= room)
      assert.equal(bar.length + more.length, menuActions(held, all).length)
    }
})

test('the menu stands above what it belongs to, or under it, whole inside the terminal at every edge', () => {
  const bar = { width: 300, height: MENU_ROW }
  assert.deepEqual(menuPlace(menuAnchor(menu(195, 200), AREA, 10), bar, AREA), { left: 45, top: 126 })
  assert.deepEqual(menuPlace(menuAnchor(menu(195, 10), AREA, 10), bar, AREA), { left: 45, top: 40 })
  const word = menuPlace(menuAnchor(selection(), AREA, 10), bar, AREA)
  assert.equal(word.top, 100 - 10 - 8 - MENU_ROW)
  const list = { width: 220, height: MENU_ROW * 5 }
  // With the keyboard up the terminal is short: the menu stays above its end.
  for (const area of [AREA, { width: 320, height: 240 }])
    for (const size of [bar, list])
      for (const x of [0, area.width / 2, area.width])
        for (const y of [0, area.height / 2, area.height]) {
          const { left, top } = menuPlace(menuAnchor(menu(x, y), area, 10), size, area)
          assert.ok(left >= MENU_MARGIN && left + size.width <= area.width - MENU_MARGIN, `${x},${y}`)
          assert.ok(top >= MENU_MARGIN && top + size.height <= area.height - MENU_MARGIN, `${x},${y}`)
        }
  // Everything selected, both ends out of view: still on screen.
  const whole = menuPlace(menuAnchor(selection({ start: null, end: null }), AREA, 10), bar, AREA)
  assert.ok(whole.top + MENU_ROW <= AREA.height)
})

test('Paste writes one line, asks for several, and does nothing with an empty clipboard', () => {
  assert.deepEqual(pasteStep('ls -la', null), { kind: 'write', text: 'ls -la' })
  assert.deepEqual(pasteStep('a\nb', null), { kind: 'ask', text: 'a\nb' })
  assert.deepEqual(pasteStep('', null), { kind: 'empty' })
  assert.deepEqual(pasteStep('c', 'ctrl'), { kind: 'write', text: '\x03' })
  assert.deepEqual(pasteStep('b', 'alt'), { kind: 'write', text: '\x1bb' })
})

test('Copy last command leaves the prompt and the output out', () => {
  assert.equal(terminalBlockCommand('me@mac ~ % git log -3\ncommit 1'), 'git log -3')
  assert.equal(terminalBlockCommand('$ echo $HOME > a'), 'echo $HOME > a')
  assert.equal(terminalBlockCommand('➜  ramu git:(main) ✗ pnpm test'), 'pnpm test')
  assert.equal(terminalBlockCommand('➜  ramu ls'), 'ls')
  assert.equal(terminalBlockCommand('make'), 'make')
})
