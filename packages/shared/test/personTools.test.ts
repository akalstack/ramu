import { describe, expect, it } from 'vitest'
import { guardsHome, personCall, plainValues, toolUse, type PersonServer } from '../src/personTools'

const server = (over: Partial<PersonServer> = {}): PersonServer => ({
  id: 'house',
  use: 'free',
  careful: true,
  tools: {},
  ...over,
})
const call = (tool: string, args: unknown = {}, always = false) => ({ tool, args, always })

describe('guardsHome', () => {
  it.each([
    'LockDoor',
    'front_door',
    'cover.garage',
    'alarm-panel',
    'Kamera teras',
    { entity: ['lock.back'] },
    { door: 1 },
  ])('sees %j', (value) => expect(guardsHome(value)).toBe(true))
  it.each(['block', 'outdoor_light', 'clock', 'turn_on', { area: 'kitchen', level: 3 }, null, 7])(
    'leaves %j',
    (value) => expect(guardsHome(value)).toBe(false),
  )
  it('asks about values too deep to read', () => {
    let value: unknown = 'kitchen'
    for (let depth = 0; depth < 20; depth++) value = [value]
    expect(guardsHome(value)).toBe(true)
  })
})

describe('personCall', () => {
  it('asks by default, and lets a tool the owner allowed run', () => {
    expect(personCall(server({ use: 'ask' }), call('turn_on'))).toBe('asks')
    expect(personCall(server({ use: 'ask', tools: { turn_on: 'free' } }), call('turn_on'))).toBe('runs')
    expect(personCall(server({ use: 'ask' }), call('constructor'))).toBe('asks')
  })

  it('asks every time for what the server marks, whatever the owner chose', () => {
    expect(personCall(server({ tools: { erase: 'free' } }), call('erase', {}, true))).toBe('asks-every-time')
  })

  it('never lets a yes to a broad tool cover a lock', () => {
    const allowed = server({ tools: { turn_on: 'free', open_garage: 'free' } })
    expect(personCall(allowed, call('turn_on', { name: 'Front lock' }))).toBe('asks-every-time')
    expect(personCall(allowed, call('open_garage'))).toBe('runs')
    expect(personCall(server({ careful: false }), call('turn_on', { name: 'Front lock' }))).toBe('runs')
  })
})

it('shows in the list what each tool does', () => {
  expect(toolUse(server(), { name: 'open_garage', guarded: true })).toBe('ask')
  expect(toolUse(server(), { name: 'turn_on' })).toBe('free')
  expect(toolUse(server(), { name: 'erase', always: true })).toBe('ask')
})

it('puts values in plain lines', () => {
  expect(plainValues({ area: 'kitchen', target: { names: ['a', 'b'], on: true }, extra: null })).toBe(
    'area: kitchen\ntarget names: a, b\ntarget on: true\nextra: null',
  )
})
