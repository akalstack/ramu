import { describe, expect, it } from 'vitest'
import { canEnterChatId, isChatId, targetsByApp, typedChatTarget } from '../src/chat/chatTargets'

describe('chat targets', () => {
  it('reads a typed id as each app means it', () => {
    expect(typedChatTarget('whatsapp', '+62 812-3456-789')).toMatchObject({
      chatId: '628123456789@s.whatsapp.net',
      kind: 'direct',
    })
    expect(typedChatTarget('telegram', '-100123')).toMatchObject({ chatId: '-100123', kind: 'group' })
    expect(isChatId(typedChatTarget('telegram', '600'))).toBe(true)
    expect(isChatId(typedChatTarget('telegram', 'Ibu'))).toBe(false)
    expect(isChatId(typedChatTarget('discord', ''))).toBe(false)
  })

  it('takes typed ids only where the app cannot list every chat', () => {
    expect(canEnterChatId('telegram', 'group')).toBe(true)
    expect(canEnterChatId('discord', 'direct')).toBe(true)
    expect(canEnterChatId('discord', 'group')).toBe(false)
    expect(canEnterChatId('whatsapp', 'group')).toBe(false)
    expect(canEnterChatId('slack', 'direct')).toBe(false)
  })

  it('groups by app and keeps a chosen chat that is not listed', () => {
    const chosen = typedChatTarget('telegram', '600')
    const slack = { channel: 'slack' as const, chatId: 'C1', kind: 'group' as const, name: '#team' }
    expect(targetsByApp([slack], chosen).map((group) => [group.app, group.targets])).toEqual([
      ['Telegram', [chosen]],
      ['Slack', [slack]],
    ])
  })
})
