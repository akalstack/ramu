import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')
const scale = readFileSync(new URL('../src/theme/scale.ts', import.meta.url), 'utf8')

test('the controls above the message box float in one centered row, never stacked over each other', () => {
  // One place sits on the message box's edge; nothing adds another control's height to stand above it.
  assert.equal(screen.match(/bottom: composerHeight \+ space\.s/g)?.length, 1)
  assert.doesNotMatch(screen, /away \? 34|syncShown \? 32/)
  const row = screen.slice(screen.indexOf('bottom: composerHeight + space.s'))
  const end = row.indexOf('</KeyboardLift>')
  assert.match(row.slice(0, end), /flexDirection: 'row'/)
  assert.match(row.slice(0, end), /justifyContent: 'center'/)
  assert.match(row.slice(0, end), /<Presence visible=\{away\}/)
  assert.match(row.slice(0, end), /<NextWaitingPill\s/)
  // Scroll to latest sits to the right of Next.
  assert.ok(row.indexOf('<NextWaitingPill') < row.indexOf('<Presence visible={away}'))
  // Catching up is a pill in the same row, before Next.
  assert.ok(row.indexOf('<SyncLine') >= 0 && row.indexOf('<SyncLine') < row.indexOf('<NextWaitingPill'))
  assert.match(scale, /floating: 34/)
})

test('catching up is a floating pill in that row, not a text strip over the list', () => {
  assert.doesNotMatch(screen, /position: 'absolute', top: space\.xs[^}]*\}\}>\s*<SyncLine/)
  const line = readFileSync(new URL('../src/components/WorkingLine.tsx', import.meta.url), 'utf8')
  const sync = line.slice(line.indexOf('export function SyncLine'))
  assert.match(sync, /<FloatingPill>/)
  assert.match(sync, /accessibilityLiveRegion="polite"/)
})

test('the header leaves a word out when it does not fit, and still says it aloud', () => {
  const line = readFileSync(new URL('../src/components/ThreadSubtitle.tsx', import.meta.url), 'utf8')
  // A state is the first to get the room, and the screen reader has it whatever the room.
  assert.match(line, /<StatusGlyph[\s\S]*?word: `\$\{waits\} ·`[\s\S]*?rank: 0/)
  assert.match(line, /<StatusGlyph[\s\S]*?word: `\$\{state\} ·`[\s\S]*?rank: 0/)
  assert.equal(line.match(/label=\{\[\.\.\.spoken,/g).length, 2)
})
