import { expect, it } from 'vitest'
import { isMainChatLink, MAIN_CHAT_LINK } from '../src/chatLinks'

it('knows the main chat link and nothing else', () => {
  expect(isMainChatLink(MAIN_CHAT_LINK)).toBe(true)
  expect(isMainChatLink('RAMU://topic/everything/?from=phone')).toBe(true)
  expect(isMainChatLink('ramu://topic/everything-else')).toBe(false)
  expect(isMainChatLink('ramu://topic/t1')).toBe(false)
  expect(isMainChatLink('ramu://pair?code=1')).toBe(false)
})
