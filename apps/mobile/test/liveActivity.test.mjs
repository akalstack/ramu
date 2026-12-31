import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { dismissalOver, keepOneActivity, liveActivityStep, liveActivityThreads, liveThreadStatus } =
  appModule('runtime/liveActivity')

const chat = (id, status, extra = {}) => ({
  id,
  sessionId: `s-${id}`,
  title: `Thread ${id}`,
  status,
  items: [],
  goal: null,
  lastActiveAt: 1,
  ...extra,
})

test('a waiting thread is named by what it needs from the person', () => {
  assert.equal(liveThreadStatus(chat('a', 'needs-input', { items: [{ kind: 'permission', id: 'p' }] })), 'approval')
  assert.equal(liveThreadStatus(chat('a', 'needs-input', { items: [{ kind: 'question', id: 'q' }] })), 'question')
  // An answered request no longer counts, and a host's summary covers requests older than the transcript the phone holds.
  assert.equal(
    liveThreadStatus(chat('a', 'needs-input', { items: [{ kind: 'permission', id: 'p', decision: 'allow' }] })),
    'input',
  )
  assert.equal(
    liveThreadStatus(
      chat('a', 'needs-input', { inputSummary: { count: 1, approvals: 1, connectors: 0, requests: [] } }),
    ),
    'approval',
  )
  assert.equal(liveThreadStatus(chat('a', 'running', { waitingUntil: Date.now() + 60_000 })), 'limit')
  assert.equal(
    liveThreadStatus(chat('a', 'needs-input', { goal: { status: 'paused', pausedBy: 'provider-limit' } })),
    'limit',
  )
  assert.equal(liveThreadStatus(chat('a', 'running')), 'working')
  // Its turn stands still on something that ends by itself.
  const hold = { kind: 'room', paused: { commands: 1, why: 'memory', since: 1 } }
  assert.equal(liveThreadStatus(chat('a', 'running', { hold })), 'waiting')
  assert.equal(liveThreadStatus(chat('a', 'failed')), 'failed')
  assert.equal(liveThreadStatus(chat('a', 'ready-for-review')), 'done')
  assert.equal(liveThreadStatus(chat('a', 'archived')), null)
})

test('the stretch keeps threads it followed after they finish, and never reports older finished work', () => {
  const chats = [
    chat('old', 'idle', { lastActiveAt: 5 }),
    chat('was-running', 'ready-for-review', { lastActiveAt: 4 }),
    chat('broke', 'failed', { lastActiveAt: 3 }),
    chat('runs', 'running', { lastActiveAt: 2 }),
    chat('gone', 'archived', { lastActiveAt: 6 }),
  ]
  const threads = liveActivityThreads(chats, new Set(['was-running', 'broke', 'gone']))
  assert.deepEqual(
    threads.map((t) => [t.id, t.status]),
    [
      ['was-running', 'done'],
      ['broke', 'failed'],
      ['runs', 'working'],
    ],
  )
})

test('the activity starts with work, stays while anything runs or waits, and finishes or steps aside after', () => {
  const step = (input) =>
    liveActivityStep({
      active: false,
      ongoing: 0,
      followed: 0,
      online: true,
      foreground: true,
      viewingFinished: false,
      ...input,
    })
  assert.equal(step({ ongoing: 1 }), 'start')
  // Ramu closed: the host starts it through push-to-start instead.
  assert.equal(step({ ongoing: 1, foreground: false }), 'none')
  assert.equal(step({ active: true, ongoing: 1, followed: 1 }), 'update')
  assert.equal(step({ active: true, ongoing: 0, followed: 2 }), 'finish')
  // The person is already looking at the thread that finished.
  assert.equal(step({ active: true, ongoing: 0, followed: 2, viewingFinished: true }), 'dismiss')
  // Left from an earlier run of Ramu, with that work already over.
  assert.equal(step({ active: true, ongoing: 0, followed: 0 }), 'dismiss')
  // With the host out of reach nothing is known, so the last real state stays until it goes stale.
  assert.equal(step({ active: true, ongoing: 0, followed: 2, online: false }), 'none')
  assert.equal(step({ ongoing: 0 }), 'none')
})

test('one activity at a time: a host-started one beside the app’s is ended, and taken over when the app has none', () => {
  // The app's own and one a host pushed while Ramu was open: the host's goes.
  assert.deepEqual(keepOneActivity({ live: ['app', 'host'], current: 'app', finishing: null, dismissed: false }), {
    adopt: null,
    end: ['host'],
  })
  // None of the app's own: the host's is kept and followed instead of starting a second.
  assert.deepEqual(keepOneActivity({ live: ['host', 'other'], current: null, finishing: null, dismissed: false }), {
    adopt: 'host',
    end: ['other'],
  })
  // The one showing finished work stays its few minutes; one for a host the person dismissed is not taken over.
  assert.deepEqual(keepOneActivity({ live: ['done', 'host'], current: null, finishing: 'done', dismissed: true }), {
    adopt: null,
    end: ['host'],
  })
})

test('an activity swiped away (or ended without Ramu asking) stays hidden only until the work is over', () => {
  // Still working: the person asked not to see it for this work.
  assert.equal(dismissalOver({ dismissed: true, ongoing: 2, online: true }), false)
  // Nothing works or waits any more: the next work shows it again.
  assert.equal(dismissalOver({ dismissed: true, ongoing: 0, online: true }), true)
  // An unreachable host says nothing about its work, and nothing was dismissed.
  assert.equal(dismissalOver({ dismissed: true, ongoing: 0, online: false }), false)
  assert.equal(dismissalOver({ dismissed: false, ongoing: 0, online: true }), false)
})

test('a moment with nothing running (a steer, the gap between turns) does not call the work done', () => {
  const base = { active: true, ongoing: 0, followed: 1, online: true, foreground: true, viewingFinished: false }
  assert.equal(liveActivityStep({ ...base, quietMs: 1_000 }), 'none')
  assert.equal(liveActivityStep({ ...base, quietMs: 7_000 }), 'finish')
  assert.equal(dismissalOver({ dismissed: true, ongoing: 0, quietMs: 1_000, online: true }), false)
  assert.equal(dismissalOver({ dismissed: true, ongoing: 0, quietMs: 7_000, online: true }), true)
})

test('a turn that ended while the commands it waits on still run is still at work, not done', () => {
  const waits = { helperSummary: { active: 1, waiting: 0, commands: 1, commandNames: ['pnpm test'] } }
  assert.equal(liveThreadStatus(chat('a', 'ready-for-review', waits)), 'working')
  assert.equal(liveThreadStatus(chat('a', 'idle', waits)), 'working')
  assert.equal(liveThreadStatus(chat('a', 'idle', { helperSummary: { active: 0, waiting: 0 } })), 'done')
  // An active goal starts its next turn by itself; a paused one waits for the person.
  assert.equal(liveThreadStatus(chat('a', 'ready-for-review', { goal: { status: 'active' } })), 'working')
  assert.equal(
    liveThreadStatus(chat('a', 'ready-for-review', { goal: { status: 'paused', pausedBy: 'user' } })),
    'done',
  )
})

test('a chat shows only while it waits on the person; the threads it starts show as their own', () => {
  const channel = { id: 'ramu-chat', name: 'Chat', inApp: true }
  const chats = [
    chat('chat-reply', 'running', { channel }),
    chat('chat-asks', 'needs-input', { channel, items: [{ kind: 'permission', id: 'p' }] }),
    chat('chat-replied', 'idle', { channel }),
    chat('started', 'running'),
  ]
  const ids = liveActivityThreads(chats, new Set(['chat-replied'])).map((thread) => thread.id)
  assert.deepEqual(ids.sort(), ['chat-asks', 'started'])
})
