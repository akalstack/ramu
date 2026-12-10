import { describe, expect, it } from 'vitest'
import {
  IN_APP_CHAT_ID,
  chatsAttention,
  chatsLayout,
  chatsSection,
  groupRows,
  isConversation,
  isInAppChat,
} from '../src/chat/conversations'
import { isQuietReply } from '../src/chat/quietReply'
import { NO_PROJECT, type Task } from '../src/types/workspace'

type Listed = Pick<Task, 'id' | 'projectId' | 'channel' | 'reportsTo'> & { host: string }

const thread = (id: string, own: Partial<Listed> = {}): Listed => ({ id, projectId: 'p', host: 'a', ...own })
const chat = (id: string, own: Partial<Listed> = {}) =>
  thread(id, { projectId: NO_PROJECT, channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true }, ...own })
const telegram = (id: string, own: Partial<Listed> = {}) =>
  thread(id, { projectId: NO_PROJECT, channel: { id: 'tg', name: 'Telegram' }, ...own })
const ids = (tasks: readonly { id: string }[]) => tasks.map((task) => task.id)

describe('chatsSection', () => {
  it('tells chats from host data, never from a title', () => {
    expect(isInAppChat(chat('c'))).toBe(true)
    expect(isInAppChat(telegram('t'))).toBe(false)
    expect(isConversation(telegram('t'))).toBe(true)
    expect(isConversation(thread('Chat'))).toBe(false)
    // A chat app's thread in a project is a thread it started, not the conversation itself.
    expect(isConversation({ projectId: 'p', channel: { id: 'tg', name: 'Telegram' } })).toBe(false)
  })

  it('leads with each host’s chats in the app, then each chat app, and lists the rest below once', () => {
    const { groups, rest } = chatsSection(
      [thread('work'), telegram('dm'), chat('plan'), chat('other', { host: 'b' }), chat('ideas')],
      (task) => task.host,
    )
    expect(groups.map((group) => [group.key, group.kind, ids(group.tasks)])).toEqual([
      ['a:ramu-chat', 'in-app', ['plan', 'ideas']],
      ['b:ramu-chat', 'in-app', ['other']],
      ['a:tg', 'chat-app', ['dm']],
    ])
    expect(ids(rest)).toEqual(['work'])
  })

  it('lists a thread reporting to a chat on its host under that chat, and every other thread below', () => {
    const { groups, rest } = chatsSection(
      [
        chat('plan'),
        thread('fix', { reportsTo: 'plan' }),
        thread('review', { reportsTo: 'fix' }),
        thread('remote', { reportsTo: 'plan', host: 'b' }),
        telegram('dm'),
        thread('asked', { reportsTo: 'dm' }),
      ],
      (task) => task.host,
    )
    expect(groupRows(groups[0]!).map((row) => [row.task.id, row.depth])).toEqual([
      ['plan', 0],
      ['fix', 1],
    ])
    expect(groupRows(groups[1]!).map((row) => [row.task.id, row.depth])).toEqual([
      ['dm', 0],
      ['asked', 1],
    ])
    expect(ids(rest)).toEqual(['review', 'remote'])
  })
})

describe('chatsLayout', () => {
  const { groups } = chatsSection([telegram('dm'), chat('plan')], (task) => task.host)

  it('shows the heading while a host keeps chats on, and Start a chat only when it has none', () => {
    expect(chatsLayout(groups, ['a'], () => true, 'a')).toMatchObject({ shown: true, heading: true, startRow: false })
    const fresh = chatsLayout([], ['a'], () => true, 'a')
    expect(fresh).toMatchObject({ shown: true, heading: true, chatHost: 'a', startRow: true })
  })

  it('hides the chats in the app while they are off, or on a host too old to say, and keeps chat apps', () => {
    const off = chatsLayout(groups, ['a'], () => false, 'a')
    expect(off).toMatchObject({ shown: true, heading: false, chatHost: null, startRow: false })
    expect(off.groups.map((group) => group.kind)).toEqual(['chat-app'])
    expect(chatsLayout([], ['a'], () => undefined, 'a').shown).toBe(false)
  })

  it('starts a chat on the host on screen when it keeps chats, else on the first that does', () => {
    expect(chatsLayout([], ['a', 'b'], (host) => host === 'b', 'a').chatHost).toBe('b')
    expect(chatsLayout([], ['a', 'b'], () => true, 'b').chatHost).toBe('b')
  })
})

describe('chatsAttention', () => {
  it('marks the folded heading amber before working', () => {
    expect(chatsAttention(['idle', 'running', 'needs-you'] as const, (need) => need)).toBe('needs-you')
    expect(chatsAttention(['idle', 'running'] as const, (need) => need)).toBe('running')
    expect(chatsAttention(['idle'] as const, (need) => need)).toBeNull()
  })
})

describe('isQuietReply', () => {
  it('is only (quiet) on its own', () => {
    expect(isQuietReply(' (quiet)\n')).toBe(true)
    expect(isQuietReply('(Quiet)')).toBe(true)
    expect(isQuietReply('(quiet) but here is news')).toBe(false)
    expect(isQuietReply('')).toBe(false)
  })
})
