import { describe, expect, it } from 'vitest'
import { CI_WAIT_REFUSAL } from '@ramu/shared/ciWaitCommands'
import { ciWaitHooks } from '../src/agent/ciWaitHooks'

const runHook = async (command: string) => {
  const hook = ciWaitHooks().PreToolUse![0]!.hooks[0]!
  return hook(
    { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, tool_use_id: 'call-1' } as never,
    'call-1',
    { signal: new AbortController().signal },
  )
}

describe('ciWaitHooks', () => {
  it('denies CI polling commands with the Ramu wait message', async () => {
    expect(await runHook('gh pr checks --watch')).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: CI_WAIT_REFUSAL,
      },
    })
    expect(await runHook('sleep 120 && gh pr view 12')).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: CI_WAIT_REFUSAL,
      },
    })
  })

  it('allows one-shot reads and unrelated commands', async () => {
    expect(await runHook('gh pr checks 12')).toEqual({})
    expect(await runHook('gh pr view 12')).toEqual({})
    expect(await runHook('git status')).toEqual({})
  })
})
