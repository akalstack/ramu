import { describe, expect, it } from 'vitest'
import {
  EMOJI_GROUPS,
  isPlaceholderTopicName,
  nextTopicName,
  suggestTopicEmoji,
  topicNameFrom,
} from '../src/topicEmoji'

describe('topic emoji', () => {
  it('suggests an emoji from what a first message is about, or a speech bubble', () => {
    expect(suggestTopicEmoji('Plan the phone release for Friday')).toBe('🚀')
    expect(suggestTopicEmoji('Why does checkout crash?')).toBe('🐛')
    expect(suggestTopicEmoji('Redesign the settings UI')).toBe('🎨')
    expect(suggestTopicEmoji('hello')).toBe('💬')
  })

  it('offers each emoji once in the picker', () => {
    const all = EMOJI_GROUPS.flatMap((group) => group.emoji)
    expect(new Set(all).size).toBe(all.length)
  })
})

describe('new topic names', () => {
  it('numbers New topic while that name is open', () => {
    expect(nextTopicName([])).toBe('New topic')
    expect(nextTopicName(['New topic', 'Billing'])).toBe('New topic 2')
    expect(nextTopicName(['New topic', 'New topic 2'])).toBe('New topic 3')
  })

  it('knows the names it gave, so a first message may replace only those', () => {
    expect(isPlaceholderTopicName('New topic')).toBe(true)
    expect(isPlaceholderTopicName('New topic 4')).toBe(true)
    expect(isPlaceholderTopicName('New topic plans')).toBe(false)
  })

  it('names a topic from the first line of its first message, cut at a word', () => {
    expect(topicNameFrom('\n  Fix the login bug.\nmore')).toBe('Fix the login bug')
    expect(topicNameFrom('Plan the whole migration of the billing database to the new cluster')).toBe(
      'Plan the whole migration of the billing…',
    )
  })
})
