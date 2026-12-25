import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { feedEndGap, feedEndInset } from '../src/runtime/feedEnd.ts'
import { appModule, sharedModule } from './tsModule.mjs'

const { finishedStateKeys, threadStateWords } = sharedModule('chat/threadStates')
const { chatStates, saysGoal } = appModule('runtime/threadStates')

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
const pr = (over = {}) => ({
  repoId: 'r',
  number: 7,
  title: 'Fix the total',
  url: 'https://example.com/pull/7',
  state: 'open',
  draft: false,
  stage: 'checks-failing',
  ...over,
})
const chat = (over = {}) => ({
  id: 'mac:t',
  taskId: 't',
  computerId: 'mac',
  sessionId: 's',
  status: 'idle',
  createdAt: 1,
  lastActiveAt: 1,
  items: [],
  queue: [],
  goal: null,
  ...over,
})
const states = (over = {}, facts = {}, seen = () => false) =>
  chatStates(
    chat(over),
    {
      items: [],
      asked: false,
      creation: null,
      sending: false,
      atLimit: false,
      threadsAtLimit: false,
      viewer: false,
      ...facts,
    },
    seen,
  )
const kinds = (...args) => states(...args).map((state) => state.kind)
const goal = { id: 'g', objective: 'Ship it', status: 'paused', reason: '' }
const message = { id: 'm', text: 'Next', mode: 'queue' }

test('one row leads and the rest are counted behind it, in the order the desktop uses', () => {
  const all = states({
    status: 'failed',
    failure: 'Out of credit',
    pullRequest: pr({ stage: 'ready' }),
    waitsOn: { threadId: 'x', title: 'Import' },
    queue: [message],
    queuePaused: true,
    goal,
  })
  assert.deepEqual(
    all.map((state) => state.kind),
    ['reason', 'queue-paused', 'goal', 'pull-request', 'after-thread'],
  )
  assert.equal(threadStateWords(all[0], say).title, 'Stopped by an error: Out of credit')
  assert.equal(saysGoal(all), true)
  assert.equal(saysGoal(states({ goal: { ...goal, status: 'active' } })), false)
})

test('a finished state goes once seen, a failed one stays', () => {
  const merged = { pullRequest: pr({ state: 'merged', stage: 'merged' }) }
  const keys = finishedStateKeys(states(merged))
  assert.equal(keys.length, 1)
  assert.deepEqual(
    kinds(merged, {}, (key) => keys.includes(key)),
    [],
  )
  assert.deepEqual(finishedStateKeys(states({ pullRequest: pr() })), [])
  assert.deepEqual(
    kinds({ pullRequest: pr() }, {}, () => true),
    ['pull-request'],
  )
})

test('a failure gives way in the frame a message leaves, and a steer is no held message', () => {
  assert.deepEqual(kinds({ status: 'failed' }), ['reason'])
  assert.deepEqual(kinds({ status: 'failed' }, { sending: true }), [])
  assert.deepEqual(kinds({ queue: [{ ...message, mode: 'steer' }], queuePaused: true }), [])
  // One still waiting on this phone for its host says so on its own row.
  assert.deepEqual(kinds({ pending: true, pullRequest: pr() }), [])
})

test('what the strip says is no longer drawn at the end of the conversation too', () => {
  const screen = read('app/chat/[id]/index.tsx')
  const footer = screen.slice(screen.indexOf('ListFooterComponent='), screen.indexOf('</RevealOpened.Provider>'))
  assert.match(footer, /<WorkingLine/)
  assert.doesNotMatch(footer, /PullRequest|<Card|<Button/)
  assert.equal(screen.match(/<ThreadStateStrip/g).length, 1)
  // Its limit and the threads waiting at one are drawn by the strip alone.
  assert.doesNotMatch(read('components/Composer.tsx'), /<LimitTray|<WaitingThreadsRow/)
})

test('the words give way before the action, which keeps a full touch target', () => {
  const row = read('components/StateNotice.tsx')
  assert.match(row, /numberOfLines=\{1\} style=\{\{ flexShrink: 1 \}\}/)
  assert.match(row, /flexShrink: 0/)
  assert.match(row, /minHeight: 44/)
})

test('a reader who scrolled up stays where they are when the strip appears; only the end moves down', () => {
  const ROW = 44
  const before = feedEndInset({ composerHeight: 120, pillRow: 52, endGap: 8 })
  const after = feedEndInset({ composerHeight: 120 + ROW, pillRow: 52, endGap: 8 })
  // The pills stand on the same height, so they rise with it and nothing overlaps.
  assert.equal(after - before, ROW)
  const gap = (endInset) =>
    feedEndGap({
      os: 'android',
      contentHeight: 5000,
      viewportHeight: 800,
      scrollOffset: 2000,
      endInset,
      keyboardInset: 0,
    })
  // The offset is the reader's: the strip adds room after the last row and never scrolls the list itself.
  assert.equal(gap(after) - gap(before), ROW)
  assert.doesNotMatch(read('components/ThreadStateStrip.tsx'), /scrollTo|scrollToEnd|LayoutAnimation|entering=/)
  const screen = read('app/chat/[id]/index.tsx')
  assert.match(screen, /bottom: composerHeight \+ space\.s/)
})
