import { describe, expect, it, vi } from 'vitest'

const stored = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
})
const { openOn, setOpenOn } = await import('../src/openOn')

describe('Open Ramu on', () => {
  it('starts where the person left off until they choose a fixed section', () => {
    expect(openOn()).toBe('last')
    setOpenOn('threads')
    expect(openOn()).toBe('threads')
    setOpenOn('last')
    expect(openOn()).toBe('last')
    expect(localStorage.getItem('ramu.open-on')).toBeNull()
  })

  it("starts on Threads on a device that chose Ramu's chat", () => {
    localStorage.setItem('ramu.open-on', 'ramu')
    expect(openOn()).toBe('threads')
  })
})
