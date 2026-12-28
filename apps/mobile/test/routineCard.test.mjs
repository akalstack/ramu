import test from 'node:test'
import assert from 'node:assert/strict'
import { routineCardLines } from '../src/runtime/routineModel.ts'
import { transcript } from '../src/runtime/transcript.ts'

const say = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values?.[key] ?? ''))

const routine = {
  id: 'r1',
  name: 'Ingetin minta voucher Grab',
  state: 'active',
  rule: { kind: 'once', at: '2026-12-15T10:00:00+07:00' },
  timezone: 'Asia/Jakarta',
  prompt: '',
  message: 'Minta voucher',
  targetTaskId: null,
  nextRunAt: Date.parse('2026-12-15T10:00:00+07:00'),
}

test('a routine made in a thread is its own card, carrying the routine', () => {
  const [item] = transcript([{ kind: 'routine', routine }])
  assert.equal(item.kind, 'routine')
  assert.equal(item.routine, routine)
})

test('the card says what the desktop card says, in its order', () => {
  assert.deepEqual(routineCardLines(routine, 'en', say), {
    facts: ['Runs once · Asia/Jakarta', 'Free message'],
    next: 'Tue, Dec 15 · 10:00 GMT+7',
  })
})

test('where it runs, a missing next run and an event rule read plainly', () => {
  const card = routineCardLines(
    {
      ...routine,
      rule: { kind: 'webhook', source: 'generic' },
      prompt: 'Check it',
      destination: { kind: 'thread', title: 'Release' },
      nextRunAt: null,
    },
    'en',
    say,
  )
  assert.deepEqual(card, {
    facts: ['When a request arrives', 'Agent · uses plan', 'Runs in thread Release'],
    next: 'No upcoming run',
  })
})

test('a routine that answers in a chat app says so', () => {
  const app = { kind: 'chat', title: 'WhatsApp', state: 'open', app: 'whatsapp' }
  const place = (more) => routineCardLines({ ...routine, ...more }, 'en', say).facts.at(-1)
  assert.equal(place({ prompt: 'Check it', destination: app }), 'Runs in WhatsApp')
  assert.equal(place({ prompt: 'Check it', answers: app }), 'Own thread, result sent to WhatsApp')
})
