import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const card = readFileSync(new URL('../src/components/DeliveryCard.tsx', import.meta.url), 'utf8')

test('the Delivering card wraps its buttons and gives the review switch a line of its own, inside the card', () => {
  const actions = card.slice(card.indexOf('// phone or with large text'), card.indexOf('<ReviewSwitch hostId'))
  assert.match(actions, /flexDirection: 'row', flexWrap: 'wrap'/)
  // The switch sits after the buttons' row closes, not inside it, so it never pushes past the card's right edge.
  assert.match(actions, /<\/View>\s*\{projectId \? $/)
  const review = card.slice(card.indexOf('function ReviewSwitch'))
  assert.doesNotMatch(review.slice(0, 1500), /marginLeft: 'auto'/)
  assert.match(review, /style=\{\{ flex: 1, minWidth: 0 \}\}/)
})

test('the card header, phase rows and failure files shrink instead of passing the card edge at 375pt with large text', () => {
  // The title takes the room left and wraps to two lines; the dots and the time keep their size beside it.
  assert.match(card, /tone=\{tone\} style=\{\{ flex: 1, minWidth: 0 \}\} numberOfLines=\{2\}/)
  const phase = card.slice(card.indexOf('function PhaseRow'), card.indexOf('function FailureDigest'))
  assert.match(phase, /maxWidth: '60%'/)
  assert.match(phase, /style=\{\{ flex: 1, minWidth: 0 \}\} numberOfLines=\{1\}/)
  const failure = card.slice(card.indexOf('function FailureDigest'))
  assert.match(failure, /flexWrap: 'wrap'/)
  assert.match(failure, /maxWidth: '100%'/)
  assert.match(failure, /ellipsizeMode="middle"/)
})
