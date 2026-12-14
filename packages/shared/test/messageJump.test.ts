import { expect, it } from 'vitest'
import { jumpGoneText, jumpStep, TRIM_MARKER_TITLE, trimMarker } from '../src/chat/messageJump'
import type { AgentEvent } from '../src/types'

it('reads the history, then the earlier work, before calling a message gone', () => {
  expect(jumpStep(true, 'held', true)).toBe('show')
  expect(jumpStep(false, 'held', false)).toBe('read')
  expect(jumpStep(false, 'read', true)).toBe('read-work')
  expect(jumpStep(false, 'read', false)).toBe('gone')
  expect(jumpStep(false, 'work', true)).toBe('gone')
})

it('says a message was cleared with the older ones when the thread says they were', () => {
  const note: AgentEvent = {
    kind: 'user',
    text: 'Older messages were cleared after 30 days',
    from: { kind: 'ramu', title: TRIM_MARKER_TITLE, values: { 0: '30' } },
  }
  const say = (text: string, values?: Record<string, string>) => text.replace('{0}', values?.['0'] ?? '')
  expect(trimMarker([{ kind: 'user', text: 'Hi' }])).toBeUndefined()
  expect(jumpGoneText(say, trimMarker([note])?.days)).toBe(
    'That message was cleared with the older messages after 30 days.',
  )
  expect(jumpGoneText(say)).toContain('no longer in this conversation')
})
