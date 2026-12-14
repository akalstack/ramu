import { expect, it } from 'vitest'
import { knownToolFailure } from '../src/chat/toolFailure'

const say = (text: string) => text

it("says a known refusal of a Ramu tool in the person's words, and leaves anything else to the output", () => {
  expect(knownToolFailure('{"error":"No active goal. Only the user can resume a paused goal."}', say)).toBe(
    'Goal is paused; only you can resume it',
  )
  expect(knownToolFailure('Error: Only the user can resume this goal.', say)).toBe(
    'Goal is paused; only you can resume it',
  )
  expect(knownToolFailure('Error: no goal here', say)).toBeNull()
  expect(knownToolFailure(undefined, say)).toBeNull()
})
