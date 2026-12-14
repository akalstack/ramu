import { describe, expect, it } from 'vitest'
import { connectorIsOn } from '../src/builtInConnectors'
import { mcpServerIsOn } from '../src/mcp'

const key = (state: 'saved' | 'missing' | 'failed') => ({
  id: 'key',
  label: 'Key',
  state,
  account: null,
  identities: [],
})

describe('what a switch shows', () => {
  it('is off for a connector still waiting for its key, or turned off', () => {
    expect(connectorIsOn({ enabled: true, credentials: [key('missing')] })).toBe(false)
    expect(connectorIsOn({ enabled: true, credentials: [key('failed')] })).toBe(false)
    expect(connectorIsOn({ enabled: false, credentials: [key('saved')] })).toBe(false)
    expect(connectorIsOn({ enabled: true, credentials: [key('saved')] })).toBe(true)
  })

  it('is off for a server no agent has yet, or one turned off', () => {
    const login = { provider: 'codex' as const, accountId: 'default', tools: [] }
    expect(mcpServerIsOn({ connection: { enabled: true } })).toBe(false)
    expect(mcpServerIsOn({ connection: { enabled: true }, granted: [] })).toBe(false)
    expect(mcpServerIsOn({ connection: { enabled: false }, granted: [login] })).toBe(false)
    expect(mcpServerIsOn({ connection: { enabled: true }, granted: [login] })).toBe(true)
  })
})
