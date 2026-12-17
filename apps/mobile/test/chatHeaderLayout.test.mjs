import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')

// The header's status line sits in a column the bar sizes to what its actions leave, at any text size: every word in it
// gives way (and cuts with an ellipsis) instead of pushing the host's dot or the thread count into the action pill.
test('the chat header line truncates instead of running into the actions', () => {
  const subtitle = screen.slice(screen.indexOf('subtitle={'), screen.indexOf('onTitlePress={'))
  for (const text of subtitle.matchAll(/<T\b[^>]*>/g)) assert.match(text[0], /flexShrink: 1/, text[0])
  const glyph = screen.slice(screen.indexOf('const headerGlyph'), screen.indexOf('const headerChip'))
  for (const text of glyph.matchAll(/<T\b[\s\S]*?>/g)) assert.match(text[0], /flexShrink: 1, minWidth: 0/, text[0])
})

test('a chat names its host with the online dot beside the host icon, not after the name', () => {
  const chatLine = screen.slice(screen.indexOf('{headerChip ?? headerGlyph}'))
  const icon = chatLine.indexOf('<Monitor')
  const dot = chatLine.indexOf('<ConnectionDot')
  const name = chatLine.indexOf('{hostName}')
  assert.ok(icon >= 0 && dot > icon && name > dot)
})

test('a chat running threads shows one chip in its header, which opens its threads', () => {
  assert.match(screen, /\{headerChip \?\? headerGlyph\}/)
  assert.match(screen, /<StartedChip[\s\S]*?setInfoFocus\('threads'\)/)
  assert.match(screen, /focus=\{infoFocus\}/)
})

const chrome = readFileSync(new URL('../src/components/Screen.tsx', import.meta.url), 'utf8')
const transcript = readFileSync(new URL('../src/components/Transcript.tsx', import.meta.url), 'utf8')

test('the chat header floats over the transcript, which starts below it and scrolls under it', () => {
  assert.match(screen, /<Header\s+floating/)
  assert.match(screen, /paddingTop: space\.l \+ headerInset/)
  const floating = chrome.slice(chrome.indexOf('function FloatingHeader'))
  assert.match(floating, /height: 0/)
  // Back and the actions are round; only the fade's opacity changes while scrolling.
  assert.ok([...floating.matchAll(/radius=\{radius\.full\}/g)].length >= 3)
})

test('a message shows its own time in its menu, not under every message', () => {
  assert.match(transcript, /function MessageSentAt/)
  assert.doesNotMatch(transcript.slice(transcript.indexOf('export const MessageFooter')), /toLocaleTimeString/)
})
