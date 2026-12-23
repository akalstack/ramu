import { expect, it } from 'vitest'
import {
  CHAT_TOOL_CALLS_SHOWN,
  TOOL_CALLS_HIDDEN,
  chatToolCallDisplayOf,
  toolCallDisplayOf,
  transcriptRowShown,
  type TranscriptRowRole,
} from '../src/chat/toolCallDisplay'

const ROLES: TranscriptRowRole[] = [
  'message',
  'request',
  'failure',
  'changes',
  'summary',
  'other',
  'tool',
  'working',
  'helper',
  'thinking',
]

it('shows tool calls unless this device hid them', () => {
  expect(toolCallDisplayOf(undefined)).toBe('shown')
  expect(toolCallDisplayOf(null)).toBe('shown')
  expect(toolCallDisplayOf('')).toBe('shown')
  expect(toolCallDisplayOf('something else')).toBe('shown')
  expect(toolCallDisplayOf(TOOL_CALLS_HIDDEN)).toBe('hidden')
})

it('hides tool calls in chats unless this device showed them, whatever it chose for threads', () => {
  expect(chatToolCallDisplayOf(undefined)).toBe('hidden')
  expect(chatToolCallDisplayOf(null)).toBe('hidden')
  expect(chatToolCallDisplayOf('')).toBe('hidden')
  expect(chatToolCallDisplayOf(TOOL_CALLS_HIDDEN)).toBe('hidden')
  expect(chatToolCallDisplayOf(CHAT_TOOL_CALLS_SHOWN)).toBe('shown')
})

it('keeps the old stored value as the choice for threads and leaves chats on their default', () => {
  // A device that hid tool calls before the split: threads stay hidden, chats hide by default.
  expect([toolCallDisplayOf(TOOL_CALLS_HIDDEN), chatToolCallDisplayOf(undefined)]).toEqual(['hidden', 'hidden'])
  // A device that showed them (nothing saved): threads stay shown; chats now hide.
  expect([toolCallDisplayOf(undefined), chatToolCallDisplayOf(undefined)]).toEqual(['shown', 'hidden'])
})

it('draws every row while tool calls show', () => {
  for (const role of ROLES) expect(transcriptRowShown(role, 'shown')).toBe(true)
})

it('keeps only the conversation and what needs the person once tool calls are hidden', () => {
  const kept = ROLES.filter((role) => transcriptRowShown(role, 'hidden'))
  expect(kept).toEqual(['message', 'request', 'failure', 'changes', 'summary', 'other', 'working'])
})
