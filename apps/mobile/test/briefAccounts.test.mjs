import { test } from 'node:test'
import assert from 'node:assert/strict'
import { briefAccountMeta } from '../src/runtime/briefText.ts'
import { briefAccountWhy, senderName } from '../../../packages/shared/src/briefAccountText.ts'

const english = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
const now = new Date(2026, 11, 7, 9, 0).getTime()
const daysBack = (days) => new Date(2026, 11, 7 - days, 15, 0).getTime()
const row = { id: 'r', source: 'google:gmail', account: 'me@example.com', service: 'Gmail' }
const reply = (extra = {}) => ({
  ...row,
  kind: 'reply',
  messageId: 'm',
  from: '"Dewi Lestari" <dewi@example.com>',
  to: 'dewi@example.com',
  subject: 'Budget',
  at: daysBack(2),
  reason: 'question',
  draft: 'Hi',
  ...extra,
})
const meeting = (extra = {}) => ({
  ...row,
  kind: 'meeting',
  title: 'Planning',
  start: now + 3_600_000,
  end: now + 7_200_000,
  reason: 'no-prep',
  people: 3,
  ...extra,
})

test('a reply row says why it waits and how long ago, as the desktop does', () => {
  assert.equal(briefAccountWhy(reply(), now, english), 'You were asked a question 2 days ago')
  assert.equal(
    briefAccountWhy(reply({ reason: 'request', at: daysBack(1) }), now, english),
    'You were asked to do something yesterday',
  )
  assert.equal(
    briefAccountWhy(reply({ reason: 'decision', at: daysBack(0) }), now, english),
    'You were asked to decide today',
  )
})

test('a meeting row says what clashes, or how many wait without an agenda', () => {
  assert.equal(
    briefAccountWhy(meeting({ reason: 'conflict', overlaps: 'Hiring sync' }), now, english),
    'Overlaps Hiring sync',
  )
  assert.equal(briefAccountWhy(meeting(), now, english), '3 people, no agenda yet')
  assert.equal(briefAccountWhy(meeting({ people: 1 }), now, english), '1 other person, no agenda yet')
})

test('the detail line names the sender, the account and the host only when there are several', () => {
  assert.equal(
    briefAccountMeta(reply(), now, english),
    'You were asked a question 2 days ago · Dewi Lestari · me@example.com',
  )
  assert.equal(
    briefAccountMeta(meeting(), now, english, 'Studio Mac'),
    '3 people, no agenda yet · me@example.com · Studio Mac',
  )
})

test('a sender without a name shows the address', () => {
  assert.equal(senderName('<dewi@example.com>'), '<dewi@example.com>')
  assert.equal(senderName('dewi@example.com'), 'dewi@example.com')
})
