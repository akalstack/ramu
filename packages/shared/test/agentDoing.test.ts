import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOING_CLEAR_MS, DOING_MIN_MS, DoingHold, pressedName, type AgentDoing } from '../src/control/doing'

describe('the name of what an agent presses', () => {
  it('is what the control shows, on one short line', () => {
    expect(pressedName({ role: 'button', name: ' Sign\n in ' })).toBe('Sign in')
    const long = pressedName({ role: 'cell', name: 'A message that goes on and on without an end' })!
    expect([...long]).toHaveLength(32)
    expect(long.endsWith('…')).toBe(true)
    expect(pressedName({ role: 'button', name: '  ' })).toBeUndefined()
    expect(pressedName(undefined)).toBeUndefined()
  })

  it('is never what someone may have written', () => {
    for (const role of ['text field', 'secure text field', 'textbox', 'searchbox', 'combobox', 'text entry area'])
      expect(pressedName({ role, name: 'my secret' }), role).toBeUndefined()
    expect(pressedName({ role: '', tag: 'input', type: 'password', name: 'my secret' })).toBeUndefined()
    expect(pressedName({ role: '', tag: 'textarea', name: 'my secret' })).toBeUndefined()
    expect(pressedName({ role: '', tag: 'input', type: 'submit', name: 'Send' })).toBe('Send')
    expect(pressedName({ role: 'checkbox', name: 'Remember me' })).toBe('Remember me')
  })
})

describe('what the agent does, held for a moment', () => {
  const said: (AgentDoing | null)[] = []
  let hold: DoingHold
  beforeEach(() => {
    vi.useFakeTimers()
    said.length = 0
    hold = new DoingHold((doing) => said.push(doing))
  })
  afterEach(() => void vi.useRealTimers())
  const press = (name: string): AgentDoing => ({ kind: 'press', name })

  it('shows quick actions long enough to read, and of several only the last', () => {
    hold.show(press('One'))
    hold.show(press('Two'))
    hold.show(press('Three'))
    expect(said).toEqual([press('One')])
    vi.advanceTimersByTime(DOING_MIN_MS)
    expect(said).toEqual([press('One'), press('Three')])
  })

  it('stays through a run of the same action and goes once nothing follows', () => {
    hold.show({ kind: 'type' })
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(DOING_CLEAR_MS - 100)
      hold.show({ kind: 'type' })
    }
    expect(said).toEqual([{ kind: 'type' }])
    vi.advanceTimersByTime(DOING_CLEAR_MS)
    expect(said).toEqual([{ kind: 'type' }, null])
  })

  it('goes at once when the agent no longer has it, with what still waited', () => {
    hold.show(press('One'))
    hold.show(press('Two'))
    hold.clear()
    vi.advanceTimersByTime(10_000)
    expect(said).toEqual([press('One'), null])
    hold.clear()
    expect(said).toHaveLength(2)
  })
})
