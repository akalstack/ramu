import { describe, expect, it } from 'vitest'
import { EMOJI_GROUPS } from '../src/emojiChoices'

describe('emoji picker', () => {
  it('offers each emoji once in the picker', () => {
    const all = EMOJI_GROUPS.flatMap((group) => group.emoji)
    expect(new Set(all).size).toBe(all.length)
  })
})
