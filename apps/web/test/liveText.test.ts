import { expect, it } from 'vitest'
import type { AgentEvent } from '@ramu/shared/types'
import { isLiveText } from '../src/views/agent/lib/liveText'

it('keeps a reply live between a chunk arriving and the thread drawing it, so it is never read as done', () => {
  const drawn: AgentEvent = { kind: 'text', text: 'Hel', messageId: 'm' }
  const live: AgentEvent = { kind: 'text', text: 'Hello', messageId: 'm' }
  expect(isLiveText(drawn, live)).toBe(true)
  expect(isLiveText(live, live)).toBe(true)
  expect(isLiveText(drawn, null)).toBe(false)
  expect(isLiveText({ ...drawn, messageId: 'earlier' }, live)).toBe(false)
  // Without ids, only the event itself is the live one.
  expect(isLiveText({ kind: 'text', text: 'a' }, { kind: 'text', text: 'ab' })).toBe(false)
})
