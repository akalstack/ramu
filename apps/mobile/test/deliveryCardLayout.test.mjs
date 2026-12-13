import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const card = readFileSync(new URL('../src/components/DeliveryCard.tsx', import.meta.url), 'utf8')

test('the Delivering card wraps its buttons and gives the review switch a line of its own, inside the card', () => {
  const actions = card.slice(card.indexOf("title={say('Stop')}") - 400, card.indexOf('<ReviewSwitch hostId'))
  assert.match(actions, /flexDirection: 'row', flexWrap: 'wrap'/)
  // The switch sits after the buttons' row closes, not inside it, so it never pushes past the card's right edge.
  assert.match(actions, /<\/View>\s*\{projectId \? $/)
  const review = card.slice(card.indexOf('function ReviewSwitch'))
  assert.doesNotMatch(review.slice(0, 1500), /marginLeft: 'auto'/)
  assert.match(review, /style=\{\{ flex: 1, minWidth: 0 \}\}/)
})
