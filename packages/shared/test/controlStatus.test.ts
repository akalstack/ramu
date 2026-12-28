import { describe, expect, it } from 'vitest'
import {
  CONTROL_ACTION_LABEL,
  CONTROL_FIRST,
  controlBar,
  controlHolder,
  controlRowText,
  type ControlHolder,
  type ControlledThing,
} from '../src/control/status'
import { doingText } from '../src/control/doing'
import { indonesian } from '../src/locales/id'

const HOLDERS: ControlHolder[] = ['free', 'agent', 'you', 'elsewhere', 'reconnecting']
const THINGS: ControlledThing[] = ['page', 'screen', 'device']

describe('who has a page or a screen', () => {
  it('reads one answer from what the host says', () => {
    expect(controlHolder({ controller: 'none' })).toBe('free')
    expect(controlHolder({ controller: 'agent' })).toBe('agent')
    expect(controlHolder({ controller: 'human', controlledHere: true })).toBe('you')
    expect(controlHolder({ controller: 'human' })).toBe('you')
    expect(controlHolder({ controller: 'human', controlledHere: false })).toBe('elsewhere')
    // This device's own control on its way back, and another device's, which is still in use there.
    expect(controlHolder({ controller: 'human', controlledHere: false, paused: true, pausedHere: true })).toBe(
      'reconnecting',
    )
    expect(controlHolder({ controller: 'human', controlledHere: false, paused: true })).toBe('elsewhere')
  })
})

describe('the control bar', () => {
  const bar = (holder: ControlHolder, turn: boolean, over = {}) => {
    const { status, action } = controlBar({ holder, thing: 'page', turn, mayUse: true, ...over })
    return [status, action && CONTROL_ACTION_LABEL[action]]
  }

  it('says one thing and offers at most one step for each state', () => {
    for (const turn of [true, false]) {
      expect(bar('free', turn)).toEqual([null, null])
      expect(bar('agent', turn)).toEqual(['Agent is using this page', 'Take over'])
      expect(bar('elsewhere', turn)).toEqual(['In use on another device', 'Take over'])
      expect(bar('reconnecting', turn)).toEqual(['Reconnecting…', null])
    }
    expect(bar('you', true)).toEqual(["You're using this page", 'Let agent continue'])
    // Nobody waits for it, so there is nothing to say or hand back.
    expect(bar('you', false)).toEqual([null, null])
  })

  it('names a screen and a test device as what they are', () => {
    const status = (thing: ControlledThing, holder: ControlHolder) =>
      controlBar({ holder, thing, turn: true, mayUse: true }).status
    expect(status('screen', 'agent')).toBe('Agent is using this screen')
    expect(status('device', 'agent')).toBe('Agent is using this device')
    expect(status('screen', 'you')).toBe("You're using this screen")
    expect(status('device', 'you')).toBe("You're using this device")
  })

  it('offers nothing to a device that may only watch, or while the viewer waits for something else', () => {
    for (const holder of HOLDERS) {
      expect(bar(holder, true, { mayUse: false })[1]).toBeNull()
      expect(bar(holder, true, { note: 'View only' })).toEqual(['View only', null])
    }
  })

  it('says that the agent’s last action still finishes after the person took over', () => {
    expect(bar('you', true, { settling: true })).toEqual(['Waiting for the agent’s last action', 'Let agent continue'])
    expect(bar('agent', true, { settling: true })[0]).toBe('Agent is using this page')
  })

  it('says the most important thing alone: an error, then the wait for a picture, then who has it', () => {
    const said = (over: object) => {
      const { status, tone, action } = controlBar({
        holder: 'agent',
        thing: 'device',
        turn: true,
        mayUse: true,
        doing: { kind: 'scroll' },
        ...over,
      })
      return [status, tone, action]
    }
    const connecting = 'Connecting…'
    const error = 'Not available'
    expect(said({ error, connecting, picture: false })).toEqual([error, 'error', null])
    // A picture that stopped is still there to be taken over.
    expect(said({ error, picture: true })).toEqual([error, 'error', 'take'])
    expect(said({ connecting })).toEqual([connecting, 'busy', null])
    expect(said({})).toEqual(['Agent is using this device', 'agent', 'take'])
    expect(said({ holder: 'elsewhere' })).toEqual(['In use on another device', 'still', 'take'])
    expect(said({ holder: 'you' })).toEqual(["You're using this device", 'still', 'release'])
    expect(said({ holder: 'free' })).toEqual([null, null, null])
  })

  it('names the app whose window is shared', () => {
    const bar = (holder: ControlHolder) =>
      controlBar({ holder, thing: 'screen', name: 'Notes', turn: true, mayUse: true })
    expect(bar('agent')).toMatchObject({ status: 'Agent is using {0}', values: { 0: 'Notes' } })
    expect(bar('you')).toMatchObject({ status: "You're using {0}", values: { 0: 'Notes' } })
  })

  it('says what the agent does only while the agent has it', () => {
    const doing = { kind: 'press', name: 'Sign in' } as const
    const bar = (holder: ControlHolder) => controlBar({ holder, thing: 'device', turn: true, mayUse: true, doing })
    expect(bar('agent').doing).toEqual({ text: 'Agent is tapping {0}', values: { 0: 'Sign in' } })
    for (const holder of ['free', 'you', 'elsewhere', 'reconnecting'] as const)
      expect(bar(holder).doing).toBeUndefined()
  })

  it('has every word in Indonesian, short ones included', () => {
    const words = new Set<string>([...Object.values(CONTROL_ACTION_LABEL), ...Object.values(CONTROL_FIRST)])
    for (const thing of THINGS)
      for (const holder of HOLDERS)
        for (const settling of [true, false]) {
          const { status, short } = controlBar({ holder, thing, turn: true, mayUse: true, settling })
          if (status) words.add(status).add(short!)
          const named = controlBar({ holder, thing, name: 'Notes', turn: true, mayUse: true }).status
          if (named) words.add(named)
        }
    for (const kind of ['press', 'type', 'key', 'scroll', 'drag', 'select', 'upload'] as const)
      for (const thing of THINGS)
        for (const doing of [{ kind }, { kind, name: 'Sign in' }]) words.add(doingText(doing, thing).text)
    for (const word of words) expect(indonesian[word], word).toBeTruthy()
  })

  it('gives a list row the same words, and none while a connection comes back', () => {
    expect(controlRowText('agent', 'page', true)).toBe('Agent is using this page')
    expect(controlRowText('you', 'page', false)).toBeNull()
    expect(controlRowText('reconnecting', 'page', true)).toBeNull()
    expect(controlRowText('free', 'page', true)).toBeNull()
  })
})
