import { describe, expect, it } from 'vitest'
import type { TopicChannelBinding } from '@ramu/shared/types'
import { isChannelTopic } from '@ramu/shared/topicList'
import { topicUnread } from '../src/ramu/channelTopics'

const binding: TopicChannelBinding = { channelId: 'telegram-1', conversationId: 'group-1', thread: '', name: 'Team' }
const plain = { taskId: 'chat', threadIds: ['t1', 't2'], channels: [] }
const channel = { ...plain, channels: [binding] }
const finished = () => ({ status: 'idle' as const })
const failed = () => ({ status: 'failed' as const })

describe('isChannelTopic', () => {
  it('is a channel topic only while a chat-app conversation talks to it', () => {
    expect(isChannelTopic(plain)).toBe(false)
    expect(isChannelTopic(channel)).toBe(true)
  })
})

describe('topicUnread', () => {
  it('counts a finished answer in a topic the person made', () => {
    expect(topicUnread(plain, new Set(['chat']), finished)).toBe(true)
  })

  it('skips a channel topic answer the chat app already delivered', () => {
    expect(topicUnread(channel, new Set(['chat']), finished)).toBe(false)
  })

  it('counts a channel topic that failed, which the chat app never shows as an answer', () => {
    expect(topicUnread(channel, new Set(['chat']), failed)).toBe(true)
  })

  it('counts a thread result in any topic', () => {
    expect(topicUnread(channel, new Set(['t2']), finished)).toBe(true)
    expect(topicUnread(plain, new Set(['t1']), finished)).toBe(true)
  })

  it('is read when nothing in it is unread', () => {
    expect(topicUnread(channel, new Set(['elsewhere']), finished)).toBe(false)
  })
})
