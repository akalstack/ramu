import { describe, expect, it } from 'vitest'
import { latestMovableCall } from '../src/chat/threadStatus'
import { canMoveCommands, isMovableCall } from '../src/chat/workRow'
import type { AgentEvent, ThreadHold } from '../src/types'

describe('moving a command to the background', () => {
  it('is offered only for a running Claude thread the person may change, on a host that answers', () => {
    const at = { provider: 'claude-code', running: true, viewOnly: false, online: true }
    expect(canMoveCommands(at)).toBe(true)
    for (const other of [{ provider: 'codex' }, { running: false }, { viewOnly: true }, { online: false }])
      expect(canMoveCommands({ ...at, ...other })).toBe(false)
    expect(isMovableCall('Bash', false)).toBe(true)
    expect(isMovableCall('Bash', true)).toBe(false)
    expect(isMovableCall('Read', false)).toBe(false)
  })

  it('finds the newest running command of the thread’s own for the status line', () => {
    const call = (toolUseId: string, name = 'Bash', agentId?: string): AgentEvent => ({
      kind: 'tool-use',
      toolUseId,
      name,
      summary: toolUseId,
      ...(agentId ? { agentId } : {}),
    })
    const events = [call('old'), call('new'), call('read', 'Read'), call('helper', 'Bash', 'a')]
    const running = (id: string) => id !== 'done'
    expect(latestMovableCall(events, running, undefined)).toBe('new')
    expect(latestMovableCall([...events, call('done')], running, undefined)).toBe('new')
    const hold = {
      kind: 'command',
      running: 1,
      limit: 1,
      commands: [{ toolUseId: 'new', ahead: 0, command: 'pnpm test' }],
    } as unknown as ThreadHold
    expect(latestMovableCall(events, running, hold)).toBe('old')
    expect(latestMovableCall([...events, { kind: 'user', text: 'next' }], running, undefined)).toBeNull()
  })
})
