import { describe, expect, it } from 'vitest'
import type { AgentEvent } from '../src/types/agent'
import { threadMarkdown } from '../src/chat/threadMarkdown'

const events = [
  { kind: 'user', text: 'Fix the bug' },
  { kind: 'text', text: 'Looking.' },
  { kind: 'tool-use', toolUseId: 't1', name: 'Bash', summary: 'pnpm test', input: 'SECRET=abc pnpm test' },
  { kind: 'text', text: 'Fixed.' },
  { kind: 'user', text: 'Thanks' },
] as AgentEvent[]

describe('threadMarkdown', () => {
  it('writes the conversation in order and leaves tool calls out when hidden', () => {
    expect(threadMarkdown(events, { title: 'Bug', toolCalls: 'hidden' })).toBe(
      '# Bug\n\n**You**\n\nFix the bug\n\n**Agent**\n\nLooking.\n\nFixed.\n\n**You**\n\nThanks\n',
    )
  })
  it('names tool calls by their summary only when shown', () => {
    const text = threadMarkdown(events, { title: 'Bug', toolCalls: 'shown' })
    expect(text).toContain('- Tool: pnpm test')
    expect(text).not.toContain('SECRET')
  })
  it('puts a message from another thread under its sender, not under the person', () => {
    const from = { kind: 'thread-message', title: 'Plan', detail: 'Start now' }
    const text = threadMarkdown([{ kind: 'user', text: 'Start now', from }] as AgentEvent[], {
      title: 'Bug',
      toolCalls: 'hidden',
    })
    expect(text).toContain('**Message from Plan**\n\nStart now')
    expect(text).not.toContain('**You**')
  })
})
