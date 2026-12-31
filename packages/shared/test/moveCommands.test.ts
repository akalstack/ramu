import { describe, expect, it } from 'vitest'
import { canMoveCommands, isMovableCall } from '../src/chat/workRow'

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
})
