import { describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type Routine } from '@ramu/shared/types'
import { keptTarget, sendsHere, type ToolRoutine } from '../src/background/routineToolTarget'

const value: ToolRoutine = {
  name: 'Digest',
  prompt: 'Summarize my mail',
  timezone: 'UTC',
  rule: { kind: 'daily', time: '09:00' },
  missedPolicy: 'latest',
  settings: DEFAULT_AGENT_SETTINGS,
}

describe('where an agent-made routine runs', () => {
  it('sends work asked for in a chat back to that chat, unless a place of its own was named', () => {
    expect(sendsHere(value, true)).toBe(true)
    expect(sendsHere(value, false)).toBe(false)
    expect(sendsHere({ ...value, projectId: 'p' }, true)).toBe(false)
    expect(sendsHere({ ...value, inThisThread: false }, true)).toBe(false)
    expect(sendsHere({ ...value, readOnly: true }, true)).toBe(false)
    expect(sendsHere({ ...value, prompt: '', message: 'Stand up' }, true)).toBe(false)
    expect(sendsHere({ ...value, once: true }, false)).toBe(true)
  })
  it('keeps where a routine runs through an update that does not say', () => {
    const old = { ...value, projectId: NO_PROJECT, targetTaskId: 'chat' } as Routine
    expect(keptTarget({ ...value, projectId: NO_PROJECT }, old)?.targetTaskId).toBe('chat')
    expect(keptTarget(value, old)?.targetTaskId).toBe('chat')
    expect(keptTarget({ ...value, projectId: 'p' }, old)).toBeNull()
    expect(keptTarget({ ...value, inThisThread: false }, old)).toBeNull()
    expect(keptTarget(value, { ...old, targetTaskId: null })).toBeNull()
  })
})
