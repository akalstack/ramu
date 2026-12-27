import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')

// The header's status line sits in a column the bar sizes to what its actions leave, at any text size: every word in it
// gives way (and cuts with an ellipsis) instead of pushing the host's dot or the thread count into the action pill.
test('the chat header line truncates instead of running into the actions', () => {
  const subtitle = screen.slice(screen.indexOf('subtitle={'), screen.indexOf('onTitlePress={'))
  for (const text of subtitle.matchAll(/<T\b[^>]*>/g)) assert.match(text[0], /flexShrink: 1/, text[0])
  const glyph = screen.slice(screen.indexOf('const headerGlyph'), screen.indexOf('const identity = projectIdentity'))
  for (const text of glyph.matchAll(/<T\b[\s\S]*?>/g)) assert.match(text[0], /flexShrink: 1, minWidth: 0/, text[0])
})

test('a chat names its host with the online dot beside the host icon, not after the name', () => {
  const chatLine = screen.slice(screen.indexOf('<ThreadsButton'))
  const icon = chatLine.indexOf('<Monitor')
  const dot = chatLine.indexOf('<ConnectionDot')
  // The words on screen, on a line of their own; the label a screen reader says comes before the icon.
  const name = chatLine.search(/^\s*\{hostName\}$/m)
  assert.ok(icon >= 0 && dot > icon && name > dot)
})

test('a chat has one Threads button in its header, and the same list in its menu and its details', () => {
  assert.equal(screen.match(/<ThreadsButton chat=\{chat\} onPress=\{openThreads\} \/>/g).length, 1)
  assert.match(screen, /pathname: '\/chat\/\[id\]\/threads'/)
  assert.match(screen, /label: tr\('Threads'\)[\s\S]{0,160}onPress: openThreads/)
  assert.match(screen, /onThreads=\{openThreads\}/)
})

test('an open thread reaches its files, its changes and its pull requests by itself', () => {
  assert.match(screen, /label: say_\('Browse files'\)/)
  assert.match(screen, /title: tr\('Review changes'\)[\s\S]{0,120}run: openChanges/)
  const actions = readFileSync(new URL('../src/components/ChatActions.tsx', import.meta.url), 'utf8')
  assert.match(actions, /pathname: '\/chat\/\[id\]\/pull-requests'/)
})

const chrome = readFileSync(new URL('../src/components/Screen.tsx', import.meta.url), 'utf8')
const transcript = readFileSync(new URL('../src/components/Transcript.tsx', import.meta.url), 'utf8')

test('the chat header reserves a solid opaque bar above the transcript with right-aligned actions', () => {
  assert.match(screen, /<Header\s+align="left"\s+back\s+solid/)
  assert.match(screen, /contentContainerStyle=\{\{ padding: space\.l \}\}/)
  assert.doesNotMatch(chrome, /function FloatingHeader/)
  assert.match(screen, /right=\{/)
})

test('a message shows its own time in its menu, not under every message', () => {
  assert.match(transcript, /function MessageSentAt/)
  assert.doesNotMatch(transcript.slice(transcript.indexOf('export const MessageFooter')), /toLocaleTimeString/)
})
