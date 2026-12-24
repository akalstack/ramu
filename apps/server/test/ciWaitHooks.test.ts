import { describe, expect, it } from 'vitest'
import { CI_WAIT_REFUSAL } from '@ramu/shared/ciWaitCommands'
import { ciWaitHooks } from '../src/agent/ciWaitHooks'
import { commandGate } from '../src/agent/commandGate'
import type { CommandQueue } from '../src/background/commandQueue'

const runHook = async (command: string, active?: () => boolean) => {
  const hook = ciWaitHooks(active).PreToolUse![0]!.hooks[0]!
  return hook(
    { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, tool_use_id: 'call-1' } as never,
    'call-1',
    { signal: new AbortController().signal },
  )
}

describe('ciWaitHooks', () => {
  it('denies CI polling commands when PR check delivery is active', async () => {
    expect(await runHook('gh pr checks --watch', () => true)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: CI_WAIT_REFUSAL,
      },
    })
    expect(await runHook('sleep 120 && gh pr view 12', () => true)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: CI_WAIT_REFUSAL,
      },
    })
  })

  it('allows CI polling commands when PR check delivery is inactive or unset', async () => {
    expect(await runHook('gh pr checks --watch', () => false)).toEqual({})
    expect(await runHook('sleep 120 && gh pr view 12', () => false)).toEqual({})
    expect(await runHook('gh run watch 123')).toEqual({})
  })

  it('reacts dynamically when PR check delivery toggles on and off', async () => {
    let active = false
    expect(await runHook('gh pr checks --watch', () => active)).toEqual({})
    active = true
    expect(await runHook('gh pr checks --watch', () => active)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: CI_WAIT_REFUSAL,
      },
    })
    active = false
    expect(await runHook('gh pr checks --watch', () => active)).toEqual({})
  })

  it('allows one-shot reads and unrelated commands even when active', async () => {
    expect(await runHook('gh pr checks 12', () => true)).toEqual({})
    expect(await runHook('gh pr view 12', () => true)).toEqual({})
    expect(await runHook('git status', () => true)).toEqual({})
  })
})

describe('commandGate.ciWait', () => {
  const queue = {} as CommandQueue
  const owner = { taskId: 't1', sessionId: 's1' }

  it('blocks polling only while check delivery is active', () => {
    let active = false
    const gate = commandGate(
      queue,
      owner,
      () => null,
      () => active,
    )
    expect(gate.ciWait?.('gh pr checks --watch')).toBeNull()
    active = true
    expect(gate.ciWait?.('gh pr checks --watch')).toBe(CI_WAIT_REFUSAL)
    expect(gate.ciWait?.('gh pr checks 12')).toBeNull()
    active = false
    expect(gate.ciWait?.('gh pr checks --watch')).toBeNull()
  })
})
