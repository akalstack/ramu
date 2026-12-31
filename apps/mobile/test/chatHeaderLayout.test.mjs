import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')

// The line under the title is a component of its own, shared by the light first page and the thread that takes over.
const line = readFileSync(new URL('../src/components/ThreadSubtitle.tsx', import.meta.url), 'utf8')

test('the line under the title holds only marks and whole words', () => {
  // Every word goes through FittingLine, which leaves out what does not fit; nothing there is cut or pushed out.
  assert.doesNotMatch(line, /<T\b/)
  assert.equal(line.match(/<FittingLine/g).length, 2)
})

test('a chat names its host with the online dot beside the host icon', () => {
  assert.match(line, /<Monitor[^>]*>\s*<ConnectionDot[^>]*>\s*<\/View>\s*\),\s*markWidth: 19,\s*word: hostName/)
})

test('a chat has one Threads button in its header, and the list in its menu and its details', () => {
  assert.equal(line.match(/<ThreadsButton chat=\{chat\} onPress=\{onThreads\} \/>/g).length, 1)
  assert.match(screen, /<ThreadSubtitle chat=\{chat\} onThreads=\{openLed\} \/>/)
  // Its own threads in a project, the project's in one of its threads, each over the conversation.
  assert.match(screen, /const openThreads = \(\) => onThreads\(true\)/)
  assert.match(screen, /if \(!isConversation\(chat\)\) return onThreads\(false\)/)
  // A thread that is gone by the time of the tap opens the list.
  assert.match(screen, /const openLed =[\s\S]{0,300}if \(held\) router\.push\([\s\S]{0,120}else openThreads\(\)/)
  assert.match(screen, /label: say_\(OPEN_PLACE_LABELS\.threads\)[\s\S]{0,160}onPress: openThreads/)
  assert.match(screen, /onThreads=\{openThreads\}/)
})

test('an open thread reaches its files, its changes and its pull requests by itself', () => {
  assert.match(screen, /label: say_\(OPEN_PLACE_LABELS\.files\)/)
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

test('a message’s menu gives its full date and time', () => {
  assert.match(transcript, /function MessageSentAt[\s\S]*?deviceClock\(language\)\.full\(at\)/)
})
