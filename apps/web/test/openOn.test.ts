import { describe, expect, it, vi } from 'vitest'

const stored = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
})
const { openOn, setOpenOn } = await import('../src/openOn')

describe('Open Ramu on', () => {
  it("starts on Ramu's chat until the person chooses where they left off", () => {
    expect(openOn()).toBe('ramu')
    setOpenOn('last')
    expect(openOn()).toBe('last')
    setOpenOn('ramu')
    expect(openOn()).toBe('ramu')
    expect(localStorage.getItem('ramu.open-on')).toBeNull()
  })
})
