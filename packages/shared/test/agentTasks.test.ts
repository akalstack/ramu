import { describe, expect, it } from 'vitest'
import type { AgentEvent, AgentTask } from '../src/types'
import {
  helperConversation,
  isStaleProgress,
  latestTasks,
  pendingTaskMessage,
  stillPending,
  taskMessagePrompt,
  withPendingMessages,
} from '../src/chat/agentTasks'

describe('isStaleProgress', () => {
  it('rejects running progress after a helper ended, unless it resumed later', () => {
    const ended = { status: 'stopped' as const, endedAt: 100 }
    expect(isStaleProgress(ended, { status: 'running' })).toBe(true)
    expect(isStaleProgress(ended, { status: 'running', resumedAt: 100 })).toBe(true)
    expect(isStaleProgress(ended, { status: 'running', resumedAt: 101 })).toBe(false)
  })

  it('accepts everything else', () => {
    expect(isStaleProgress(undefined, { status: 'running' })).toBe(false)
    expect(isStaleProgress({ status: 'running' }, { status: 'running' })).toBe(false)
    expect(isStaleProgress({ status: 'stopped', endedAt: 5 }, { status: 'failed' })).toBe(false)
  })

  it('keeps a stopped helper stopped in the transcript fold', () => {
    const events = [
      { kind: 'agent', agentId: 'a', name: 'A', status: 'running' },
      { kind: 'agent', agentId: 'a', name: 'A', status: 'stopped', endedAt: 10 },
      { kind: 'agent', agentId: 'a', name: 'Late', status: 'running' },
    ] as never
    expect(latestTasks(events).map((task) => task.status)).toEqual(['stopped'])
  })
})

describe('helperConversation', () => {
  const task = { agentId: 'a1', address: 'scout', name: 'Scout', status: 'running' } as AgentTask
  it('keeps the helper’s own events and what was relayed to it, without its agent id', () => {
    const events = [
      { kind: 'user', text: 'main question' },
      { kind: 'agent', ...task },
      { kind: 'text', text: 'helper thought', agentId: 'a1' },
      { kind: 'text', text: 'other helper', agentId: 'a2' },
      { kind: 'user', text: taskMessagePrompt('claude-code', task, 'look at tests') },
      { kind: 'text', text: 'main answer' },
    ] as AgentEvent[]
    expect(helperConversation(events, task)).toEqual([
      { kind: 'text', text: 'helper thought' },
      { kind: 'user', text: 'look at tests' },
    ])
  })
  it('gives a background command the call that started it', () => {
    const call = { kind: 'tool-use', toolUseId: 't1', name: 'Bash', input: {} } as AgentEvent
    const events = [call, { kind: 'tool-use', toolUseId: 't2', name: 'Bash', input: {} } as AgentEvent]
    expect(helperConversation(events, { agentId: 'b', taskType: 'local_bash', toolUseId: 't1' })).toEqual([call])
  })
})

describe('withPendingMessages', () => {
  const sent = (text: string): AgentEvent => ({ kind: 'user', text })
  const words = (events: AgentEvent[]) => events.map((event) => (event.kind === 'user' ? event.text : event.kind))

  it('shows a message at once, until the host records its own copy', () => {
    const message = pendingTaskMessage([sent('Earlier')], [], 'a', 'Go on', 1)
    expect(words(withPendingMessages([sent('Earlier')], [message], 'a'))).toEqual(['Earlier', 'Go on'])
    const recorded = [sent('Earlier'), sent('Another'), sent('Go on')]
    expect(withPendingMessages(recorded, [message], 'a')).toEqual(recorded)
    expect(stillPending(recorded, message)).toBe(false)
  })

  it('replaces the same words one copy at a time, and never shows them for another helper', () => {
    const first = pendingTaskMessage([sent('Go on')], [], 'a', 'Go on', 1)
    const second = pendingTaskMessage([sent('Go on')], [first], 'a', 'Go on', 2)
    const pending = [first, second]
    expect(withPendingMessages([sent('Go on')], pending, 'a')).toHaveLength(3)
    expect(withPendingMessages([sent('Go on'), sent('Go on')], pending, 'a')).toHaveLength(3)
    expect(withPendingMessages([sent('Go on'), sent('Go on'), sent('Go on')], pending, 'a')).toHaveLength(3)
    expect(withPendingMessages([], pending, 'b')).toEqual([])
  })
})
