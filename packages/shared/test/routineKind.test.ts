import { describe, expect, it } from 'vitest'
import { inputForKind, routineKind, switchKind } from '../src/routineKind'
import type { RoutineInput } from '../src/types/routine'

const blank: RoutineInput = {
  name: '',
  prompt: '',
  projectId: 'no-project',
  timezone: 'Asia/Jakarta',
  rule: { kind: 'daily', time: '09:00' },
  missedPolicy: 'latest',
  settings: { provider: 'claude-code', model: '', effort: null, access: 'full', autoFallback: true },
}

describe('routineKind', () => {
  it('reads the kind from what a routine holds', () => {
    expect(routineKind({ prompt: ' ' })).toBe('message')
    expect(routineKind({ prompt: 'Check the build' })).toBe('agent')
    expect(routineKind({ prompt: '', targetTaskId: 't' })).toBe('agent')
  })

  it('carries typed text across the choice and takes it back untouched', () => {
    const task = { ...blank, prompt: 'Drink water' }
    const message = switchKind(task, 'message', null)
    expect(message.input.message).toBe('Drink water')
    expect(switchKind(message.input, 'agent', message.carried).input).toEqual(task)

    const typed = { ...blank, message: 'Stand up' }
    const agent = switchKind(typed, 'agent', null)
    expect(agent.input).toMatchObject({ prompt: 'Stand up' })
    expect(agent.input.message).toBeUndefined()
    expect(switchKind(agent.input, 'message', agent.carried).input).toEqual(typed)
  })

  it('keeps what each kind has of its own, and edits to carried text', () => {
    const both = { ...blank, prompt: 'Summarize', message: 'Report time' }
    expect(switchKind(both, 'message', null).input).toEqual(both)
    const message = switchKind({ ...blank, prompt: 'Drink water' }, 'message', null)
    const edited = { ...message.input, message: 'Drink more water' }
    expect(switchKind(edited, 'agent', message.carried).input).toEqual(edited)
  })

  it('saves only the chosen kind', () => {
    const full: RoutineInput = {
      ...blank,
      prompt: 'Summarize',
      message: 'Report time',
      targetTaskId: 't',
      readOnly: true,
      thread: 'new',
      steps: [{ kind: 'check', command: 'pnpm test' }],
      deliver: { channel: 'slack', kind: 'group', chatId: 'C1', name: 'Team' },
    }
    const message = inputForKind(full, 'message')
    expect(message).toMatchObject({ prompt: '', targetTaskId: null, message: 'Report time', deliver: full.deliver })
    expect(message.steps).toBeUndefined()
    expect(message.readOnly).toBeUndefined()
    expect(message.thread).toBeUndefined()
    const agent = inputForKind(full, 'agent')
    expect(agent.deliver).toBeUndefined()
    expect(agent).toMatchObject({ prompt: 'Summarize', targetTaskId: 't', message: 'Report time' })
  })
})
