import { describe, expect, it } from 'vitest'
import type { AgentEvent, AgentTask } from '../src/types'
import {
  handbackReport,
  helperConversation,
  helperThread,
  isHandbackNote,
  isStaleProgress,
  latestTasks,
  pendingTaskMessage,
  stillPending,
  taskMessagePrompt,
  withPendingMessages,
} from '../src/chat/agentTasks'
import { helperGroupStartsOpen, helperModelLabel, helperResult } from '../src/chat/helperPresentation'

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

describe('helperThread', () => {
  const task = { name: 'Scout', prompt: 'Find the flaky test', startedAt: 10, endedAt: 70 }
  const work = [{ kind: 'text', text: 'Looking', at: 20 }] as AgentEvent[]

  it('opens on what the helper was asked, as a thread opens on the person’s message, and keeps a running turn open', () => {
    expect(helperThread(work, task, 'running')).toEqual([
      { kind: 'user', text: 'Find the flaky test', at: 10 },
      ...work,
    ])
  })

  it('closes a finished helper’s turn with its report as the answer', () => {
    expect(helperThread(work, { ...task, summary: 'It was the clock.' }, 'completed').slice(2)).toEqual([
      { kind: 'text', text: 'It was the clock.', at: 70 },
      { kind: 'result', isError: false, text: '', costUsd: null, at: 70 },
    ])
    // A report its last reply already says, or that only names its state, is not said again.
    const replied = [...work, { kind: 'text', text: 'It was the clock.' }] as AgentEvent[]
    expect(helperThread(replied, { ...task, summary: 'It was the clock.' }, 'completed').at(-2)).toEqual(replied.at(-1))
    expect(helperThread(work, { ...task, summary: 'Completed' }, 'completed').at(-2)).toEqual(work[0])
  })

  it('ends a stopped helper as a stopped turn and a failed one on its reason', () => {
    expect(helperThread(work, task, 'stopped').at(-1)).toMatchObject({ kind: 'result', text: 'interrupted' })
    expect(helperThread(work, { ...task, error: 'Out of credit' }, 'failed').at(-1)).toMatchObject({
      kind: 'result',
      isError: true,
      text: 'Out of credit',
    })
  })

  it('does not repeat a prompt its conversation already opens with, nor a command line that is its name', () => {
    const opened = [{ kind: 'user', text: 'Find the flaky test' }, ...work] as AgentEvent[]
    expect(helperThread(opened, task, 'running')).toEqual(opened)
    expect(helperThread([], { name: 'pnpm test', prompt: 'pnpm test', taskType: 'local_bash' }, 'running')).toEqual([])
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

describe('a report handed back with SubagentHandback', () => {
  const note =
    'This agent\'s report was delivered to you as a message from "fix" (its SubagentHandback call). Read it there; it is not repeated here.\n'
  const handback = (message: string): AgentEvent => ({
    kind: 'tool-use',
    toolUseId: 'h',
    name: 'SubagentHandback',
    summary: '',
    input: JSON.stringify({ message }),
    agentId: 'a',
  })
  it('stands in for the note Claude Code leaves as the summary', () => {
    const events: AgentEvent[] = [
      { kind: 'agent', agentId: 'a', name: 'Fix', status: 'running' },
      handback('Fixed the flaky test.\n\nIt waited on a timer.'),
      { kind: 'agent', agentId: 'a', name: 'Fix', status: 'completed', summary: note },
    ]
    expect(handbackReport(events, 'a')).toBe('Fixed the flaky test.\n\nIt waited on a timer.')
    expect(latestTasks(events)[0]!.summary).toBe('Fixed the flaky test.\n\nIt waited on a timer.')
    expect(helperResult(latestTasks(events)[0]!)).toBe('Fixed the flaky test.')
  })
  it('leaves no summary when the report is not in the thread, so the row says it finished', () => {
    const [task] = latestTasks([{ kind: 'agent', agentId: 'a', name: 'Fix', status: 'completed', summary: note }])
    expect(task!.summary).toBeUndefined()
    expect(helperResult(task!)).toBe('')
    expect(isHandbackNote(note)).toBe(true)
    expect(helperResult({ status: 'completed', summary: 'Done.' })).toBe('')
    expect(helperResult({ status: 'failed', summary: 'Partial', error: 'Ran out of time' })).toBe('Ran out of time')
  })
  it('starts several agents closed and one open', () => {
    expect(helperGroupStartsOpen([1])).toBe(true)
    expect(helperGroupStartsOpen([1, 2])).toBe(false)
  })
})

describe('helperModelLabel', () => {
  it('names the model and effort a helper runs on', () => {
    expect(helperModelLabel({ name: 'Map auth', model: 'claude-opus-5-5', effort: 'high' })).toBe('Opus 5.5 · High')
    expect(helperModelLabel({ name: 'Map auth', model: 'sonnet' })).toBe('Sonnet')
    expect(helperModelLabel({ name: 'Map auth', model: 'claude-haiku-4-5-20251001' })).toBe('Haiku 4.5')
    expect(helperModelLabel({ name: 'Review', model: 'gpt-5.5', effort: 'xhigh' })).toBe('GPT-5.5 · Extra High')
  })

  it('translates the effort and leaves out a model the name already says', () => {
    expect(
      helperModelLabel({ name: 'Opus 5.5', model: 'claude-opus-5-5', effort: 'low' }, (text) => `id:${text}`),
    ).toBe('id:Low')
  })

  it('names only the effort when the model is not known, and nothing when neither is', () => {
    expect(helperModelLabel({ name: 'Map auth', effort: 'high' })).toBe('High effort')
    expect(helperModelLabel({ name: 'Map auth' })).toBe('')
  })
})
