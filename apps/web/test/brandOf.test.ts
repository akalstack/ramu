import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({}) }))

import { brandOf } from '../src/connectors/parts'

describe('the mark beside a plugin or server', () => {
  it("shows each Google and Microsoft service's own mark, not the parent company's", () => {
    expect(brandOf('gmail')).toBe('gmail')
    expect(brandOf('google-calendar')).toBe('google-calendar')
    expect(brandOf('Google sheets')).toBe('google-sheets')
    expect(brandOf('outlook-calendar')).toBe('outlook')
    expect(brandOf('teams')).toBe('teams')
  })

  it("shows the maker's mark for a server named after its product", () => {
    expect(brandOf('context7')).toBe('upstash')
    expect(brandOf('Fly.io')).toBe('fly')
    expect(brandOf('grafana-mcp')).toBe('grafana')
  })

  it('leaves a name with no known mark to the letter tile', () => {
    expect(brandOf('deepwiki')).toBeNull()
  })
})
