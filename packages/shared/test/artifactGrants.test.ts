import { describe, expect, it } from 'vitest'
import { grantsFromChoices, savedGrantChoices } from '../src/artifactGrants'
import type { ArtifactAccount, ArtifactInfo } from '../src/artifacts'

const page = {
  capabilities: {
    records: { items: {} },
    ai: { purpose: 'p', web: true, mcp: ['linear'] },
    mail: { purpose: 'm' },
  },
  grants: {
    records: true,
    ai: { model: 'smart', daily: 50, web: true, mcp: ['linear'], mcpReads: ['linear'] },
    mail: ['work'],
  },
} as unknown as ArtifactInfo
const accounts = [
  { id: 'work', label: 'a', service: 'Google', mail: true, calendar: true },
  { id: 'home', label: 'b', service: 'Google', mail: true, calendar: true },
] as ArtifactAccount[]

describe('what Artifact settings saves', () => {
  it('saves back what was allowed when nothing is changed', () => {
    expect(grantsFromChoices(savedGrantChoices(page), 'smart', 50, page, accounts, false)).toEqual(page.grants)
  })

  it('takes back a capability, a server’s unasked reads and an account', () => {
    const chosen = { ...savedGrantChoices(page), records: false, 'ai:mcp:linear': false, 'mail:work': false }
    expect(grantsFromChoices(chosen, 'fast', 10, page, accounts, false)).toEqual({
      records: false,
      ai: { model: 'fast', daily: 10, web: true, mcp: [], mcpReads: [] },
      mail: false,
    })
  })
})
