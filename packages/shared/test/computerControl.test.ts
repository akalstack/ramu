import { describe, expect, it } from 'vitest'
import {
  COMPUTER_INPUT_BUSY,
  COMPUTER_LOCAL_INPUT,
  COMPUTER_REFUSALS,
  computerControllerLabel,
  longPress,
  turnedOrientation,
  computerInputRefusal,
  computerKeyAction,
  computerShortcuts,
  testDeviceShortcuts,
  TEST_DEVICE_NAVIGATION,
  frameOffset,
  needsHandoff,
  sendComputerInput,
} from '../src/computerControl'
import {
  blockedInputNotice,
  isTestDevice,
  screenWords,
  showsLocalInputLimit,
  streamsVideo,
} from '../src/computerStatus'
import { indonesian } from '../src/locales/id'

const base = {
  screen: 'thread-1',
  target: { id: 'display:main', kind: 'display' as const, name: 'Main display' },
  generation: 1,
  runtime: { id: 'local', name: 'Mac' },
  paused: false,
}

describe('computer control copy', () => {
  it('says when the person controls from another of their devices', () => {
    const human = { ...base, controller: { kind: 'human' as const, deviceId: 'phone' } }
    expect(computerControllerLabel({ ...human, controlledHere: true })).toBe(
      'You are using it. The agent picks it up again when it needs it and you have stopped.',
    )
    expect(computerControllerLabel({ ...human, controlledHere: false })).toBe('Another of your devices has control')
  })
  it('explains a pause caused by local mouse or keyboard use', () => {
    expect(
      computerControllerLabel({
        ...base,
        controller: { kind: 'human', deviceId: 'local' },
        interruption: 'local-input',
      }),
    ).toMatch(/mouse or keyboard/)
    expect(computerControllerLabel({ ...base, controller: { kind: 'agent', runId: 'r' } })).toBe(
      'The agent is using it',
    )
  })

  it('recognizes the handoff refusal and the missing-detection limit', () => {
    expect(needsHandoff('Another device controls this computer. Request an explicit handoff.')).toBe(true)
    expect(needsHandoff('Observe first')).toBe(false)
    expect(showsLocalInputLimit({ ...base, controller: { kind: 'none' }, detectsLocalInput: false })).toBe(true)
    expect(showsLocalInputLimit({ ...base, controller: { kind: 'none' }, detectsLocalInput: true })).toBe(false)
    expect(showsLocalInputLimit({ ...base, controller: { kind: 'none' } })).toBe(false)
  })
})

describe('a test device', () => {
  const device = { ...base, runtime: { id: 'test-device:task', name: 'iPhone 17' } }

  it('is never called a computer, in either language', () => {
    expect(isTestDevice(device.runtime.id)).toBe(true)
    expect(isTestDevice('local')).toBe(false)
    expect(streamsVideo(device.runtime.id)).toBe(true)
    for (const words of Object.values(screenWords(device.runtime.id))) {
      expect(words).not.toMatch(/computer/i)
      expect(indonesian[words], words).toBeTruthy()
      expect(indonesian[words]).not.toMatch(/komputer/i)
    }
  })

  it('leaves a real computer’s words as they were', () => {
    expect(screenWords('local').stop).toBe('Stop computer use')
    expect(screenWords('desktop:other').name).toBe('Computer')
  })

  it('has no note about a mouse and keyboard it does not have', () => {
    expect(showsLocalInputLimit({ ...device, controller: { kind: 'none' }, detectsLocalInput: false })).toBe(false)
  })
})

describe('a click on a screen that is not the person’s to use', () => {
  const agent = { kind: 'agent' as const, runId: 'r' }
  it('says who is using it and how to take over, naming a device as a device', () => {
    expect(blockedInputNotice({ ...base, controller: agent }, false)).toBe(
      'The agent is using this computer. Take over to use it yourself.',
    )
    expect(
      blockedInputNotice({ ...base, runtime: { id: 'test-device:task', name: 'iPhone 17' }, controller: agent }, false),
    ).toBe('The agent is using this test device. Take over to use it yourself.')
    expect(
      blockedInputNotice({ ...base, controller: { kind: 'human', deviceId: 'phone' }, controlledHere: false }, false),
    ).toBe('Another of your devices is using this computer. Take over to use it here.')
  })
  it('says nothing where the click is taken or already explained', () => {
    expect(blockedInputNotice({ ...base, controller: { kind: 'none' } }, false)).toBeNull()
    expect(
      blockedInputNotice({ ...base, controller: { kind: 'human', deviceId: 'mac' }, controlledHere: true }, false),
    ).toBeNull()
    expect(blockedInputNotice({ ...base, controller: agent }, true)).toBeNull()
  })
})

describe('frame offsets', () => {
  const frame = { width: 1600, height: 900 }
  it('maps a touch straight through a box with the frame’s own shape', () => {
    expect(frameOffset({ x: 200, y: 112.5 }, { width: 400, height: 225 }, frame)).toEqual({ x: 800, y: 450 })
  })

  it('accounts for letterbox bars in landscape and ignores touches on them', () => {
    // A tall box: the frame is 400 wide and 225 high, centered with 87.5 above it.
    const box = { width: 400, height: 400 }
    expect(frameOffset({ x: 0, y: 87.5 }, box, frame)).toEqual({ x: 0, y: 0 })
    expect(frameOffset({ x: 399, y: 311 }, box, frame)).toMatchObject({ x: 1596 })
    expect(frameOffset({ x: 200, y: 10 }, box, frame)).toBeNull()
  })

  it('refuses an empty box', () => {
    expect(frameOffset({ x: 1, y: 1 }, { width: 0, height: 0 }, frame)).toBeNull()
  })
})

describe('keyboard on a remote computer', () => {
  const press = (key: string, held: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>> = {}) => ({
    key,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...held,
  })
  it('types characters and presses named keys', () => {
    expect(computerKeyAction(press('a'))).toEqual({ kind: 'type', text: 'a' })
    expect(computerKeyAction(press('A', { shiftKey: true }))).toEqual({ kind: 'type', text: 'A' })
    expect(computerKeyAction(press('é'))).toEqual({ kind: 'type', text: 'é' })
    expect(computerKeyAction(press(' '))).toEqual({ kind: 'type', text: ' ' })
    expect(computerKeyAction(press('Enter'))).toEqual({ kind: 'key', key: 'Enter' })
    expect(computerKeyAction(press('Tab', { shiftKey: true }))).toEqual({
      kind: 'key',
      key: 'Tab',
      modifiers: ['Shift'],
    })
  })
  it('sends shortcuts with their modifiers and ignores lone modifiers and composition', () => {
    expect(computerKeyAction(press('c', { metaKey: true }))).toEqual({ kind: 'key', key: 'c', modifiers: ['Meta'] })
    expect(computerKeyAction(press('Z', { metaKey: true, shiftKey: true }))).toEqual({
      kind: 'key',
      key: 'z',
      modifiers: ['Meta', 'Shift'],
    })
    expect(computerKeyAction(press('Shift', { shiftKey: true }))).toBeNull()
    expect(computerKeyAction(press('Dead'))).toBeNull()
    expect(computerKeyAction(press('Process'))).toBeNull()
  })
  it('swaps Command and Control between a Mac and another computer', () => {
    expect(computerKeyAction(press('c', { metaKey: true }), { viewer: 'macos', target: 'linux' })).toEqual({
      kind: 'key',
      key: 'c',
      modifiers: ['Control'],
    })
    expect(computerKeyAction(press('c', { ctrlKey: true }), { viewer: 'windows', target: 'macos' })).toEqual({
      kind: 'key',
      key: 'c',
      modifiers: ['Meta'],
    })
    expect(computerKeyAction(press('c', { metaKey: true }), { viewer: 'macos', target: 'macos' })).toEqual({
      kind: 'key',
      key: 'c',
      modifiers: ['Meta'],
    })
  })
  it('uses the computer’s own command key for shortcuts', () => {
    const mac = computerShortcuts('macos').shortcuts.find((entry) => entry.id === 'copy')!
    const linux = computerShortcuts('linux').shortcuts.find((entry) => entry.id === 'copy')!
    expect(mac.action).toEqual({ kind: 'key', key: 'c', modifiers: ['Meta'] })
    expect(linux.action).toEqual({ kind: 'key', key: 'c', modifiers: ['Control'] })
    expect(computerShortcuts('linux').shortcuts.find((entry) => entry.id === 'redo')!.action).toEqual({
      kind: 'key',
      key: 'y',
      modifiers: ['Control'],
    })
    expect(computerShortcuts('macos').keys.map((entry) => entry.id)).toContain('escape')
  })
})

describe('a person’s input refused while control changes hands', () => {
  const human = (patch: Record<string, unknown> = {}) => ({
    ...base,
    generation: 5,
    controller: { kind: 'human' as const, deviceId: 'phone' },
    controlledHere: true,
    ...patch,
  })
  /** Sends that refuse with each message in turn, then succeed. */
  const host = (...refusals: string[]) => {
    const sent: number[] = []
    return {
      sent,
      send: async (generation: number) => {
        sent.push(generation)
        const refusal = refusals.shift()
        if (refusal) throw new Error(refusal)
      },
    }
  }
  const wait = async () => {}

  it('tells the refusals of input that never ran from errors to show', () => {
    expect(computerInputRefusal(COMPUTER_REFUSALS['stale-generation'])).toBe('stale')
    expect(computerInputRefusal(`Error invoking remote method 'invoke': Error: ${COMPUTER_INPUT_BUSY}`)).toBe('busy')
    expect(computerInputRefusal(COMPUTER_REFUSALS['not-controller'])).toBe('control')
    expect(computerInputRefusal(COMPUTER_REFUSALS.paused)).toBe('control')
    expect(computerInputRefusal(COMPUTER_LOCAL_INPUT)).toBe('control')
    expect(computerInputRefusal('The input may or may not have run (driver lost).')).toBeNull()
    expect(computerInputRefusal('Input is not granted for this computer.')).toBeNull()
  })

  it('sends a stale input once more at the current generation while this device still controls the screen', async () => {
    const { sent, send } = host(COMPUTER_REFUSALS['stale-generation'])
    await sendComputerInput({ generation: 4, send, session: async () => human(), wait })
    expect(sent).toEqual([4, 5])
  })

  it('never sends it again when the agent or another device has the screen, and says nothing', async () => {
    for (const now of [
      human({ controller: { kind: 'agent', runId: 'run' } }),
      human({ controlledHere: false }),
      human({ paused: true }),
      null,
    ]) {
      const { sent, send } = host(COMPUTER_REFUSALS['stale-generation'])
      await sendComputerInput({ generation: 4, send, session: async () => now, wait })
      expect(sent).toEqual([4])
    }
  })

  it('tries a stale input only once', async () => {
    const stale = COMPUTER_REFUSALS['stale-generation']
    const { sent, send } = host(stale, stale, stale)
    await sendComputerInput({ generation: 4, send, session: async () => human(), wait })
    expect(sent).toEqual([4, 5])
  })

  it('waits out the agent’s last action, then gives up quietly', async () => {
    const once = host(COMPUTER_INPUT_BUSY)
    await sendComputerInput({ generation: 5, send: once.send, session: async () => human(), wait })
    expect(once.sent).toEqual([5, 5])
    const always = host(...Array.from({ length: 50 }, () => COMPUTER_INPUT_BUSY))
    await sendComputerInput({ generation: 5, send: always.send, session: async () => human(), wait })
    expect(always.sent.length).toBeGreaterThan(2)
    expect(always.sent.length).toBeLessThan(50)
  })

  it('stays quiet when control is elsewhere, and never sends an input that may have run again', async () => {
    const elsewhere = host(COMPUTER_REFUSALS['not-controller'])
    await sendComputerInput({ generation: 5, send: elsewhere.send, session: async () => human(), wait })
    expect(elsewhere.sent).toEqual([5])
    const unknown = host('The input may or may not have run (driver lost).')
    await expect(
      sendComputerInput({ generation: 5, send: unknown.send, session: async () => human(), wait }),
    ).rejects.toThrow(/may or may not/)
    expect(unknown.sent).toEqual([5])
  })
})

describe('test device keys', () => {
  it('offers the device’s own Back, Home, app switcher and Lock instead of a computer’s shortcuts', () => {
    const { keys, shortcuts } = testDeviceShortcuts()
    expect(TEST_DEVICE_NAVIGATION.map((entry) => entry.action)).toEqual([
      { kind: 'key', key: 'Back' },
      { kind: 'key', key: 'Home' },
      { kind: 'key', key: 'AppSwitcher' },
      { kind: 'key', key: 'Lock' },
    ])
    expect(shortcuts.map((entry) => entry.id)).toEqual(['back', 'home', 'appSwitcher', 'lock', 'hideKeyboard'])
    // No Command or Control chords: a phone has no windows to close or apps to tab between.
    expect([...keys, ...shortcuts].some((entry) => entry.action.kind === 'key' && entry.action.modifiers)).toBe(false)
    for (const entry of shortcuts) expect(indonesian[entry.label], entry.label).toBeTruthy()
  })
})

describe('a touch screen', () => {
  it('takes a held press as a long press, and only where there is touch', () => {
    expect(longPress(true, 120)).toEqual({})
    expect(longPress(true, 700.4)).toEqual({ longPressMs: 700 })
    expect(longPress(true, 60_000)).toEqual({ longPressMs: 5000 })
    expect(longPress(undefined, 900)).toEqual({})
  })

  it('turns to the other shape', () => {
    expect(turnedOrientation({ width: 400, height: 900 })).toBe('landscape-left')
    expect(turnedOrientation({ width: 900, height: 400 })).toBe('portrait')
  })
})
