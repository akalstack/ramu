import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')
const scale = readFileSync(new URL('../src/theme/scale.ts', import.meta.url), 'utf8')

test('the controls above the message box float in one row: Next centred, Scroll to latest at the box edge', () => {
  // One place sits on the message box's edge; nothing adds another control's height to stand above it.
  assert.equal(screen.match(/bottom: composerHeight \+ space\.s/g)?.length, 1)
  assert.doesNotMatch(screen, /away \? 34|syncShown \? 32/)
  const row = screen.slice(screen.indexOf('bottom: composerHeight + space.s'))
  const end = row.indexOf('</KeyboardLift>')
  assert.match(row.slice(0, end), /flexDirection: 'row'/)
  assert.match(row.slice(0, end), /justifyContent: 'center'/)
  assert.match(row.slice(0, end), /<Presence visible=\{away\}/)
  assert.match(row.slice(0, end), /<NextWaitingPill /)
  // The row has the message box's width, and the button rests at its trailing edge instead of beside Next.
  assert.match(row.slice(0, end), /<ReadableColumn style=\{\{ paddingHorizontal: COMPOSER_INSET \}\}>/)
  assert.match(
    row.slice(0, end),
    /<Presence visible=\{away\} fade=\{false\} style=\{\{ position: 'absolute', end: 0, bottom: 0 \}\}>/,
  )
  // Next keeps clear of the button's place on both sides, so it stays centred, never reaches the button and never
  // moves when the button comes or goes.
  assert.match(row.slice(0, end), /paddingHorizontal: control\.floating \+ space\.s/)
  assert.doesNotMatch(row.slice(0, end), /<SyncLine/)
  assert.match(scale, /floating: 34/)
})

test('catching up is a quiet line under the header, over the list, so nothing moves when it goes', () => {
  assert.match(screen, /position: 'absolute', top: space\.xs[^}]*\}\}>\s*<SyncLine[^>]*\/>/)
})

test('the header never shows a status mark without its word', () => {
  const glyph = screen.slice(screen.indexOf('const headerGlyph'), screen.indexOf('const identity'))
  assert.match(glyph, /<StatusGlyph/)
  // Each mark is followed by its words: the threads it waits on, or its own state.
  assert.match(glyph, /tr\(headerWaits\.text/)
  assert.match(glyph, /tr\(rowStateWord\(headerStatus\)/)
})
