import { expect, it } from 'vitest'
import {
  TOOL_CALLS_HIDDEN,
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

it('draws every row while tool calls show', () => {
  for (const role of ROLES) expect(transcriptRowShown(role, 'shown')).toBe(true)
})

it('keeps only the conversation and what needs the person once tool calls are hidden', () => {
  const kept = ROLES.filter((role) => transcriptRowShown(role, 'hidden'))
  expect(kept).toEqual(['message', 'request', 'failure', 'changes', 'summary', 'other'])
})
