import { describe, expect, it } from 'vitest'
import {
  controlHolder,
  controlRowText,
  controlText,
  offersTakeOver,
  type ControlHolder,
  type ControlledThing,
} from '../src/control/status'
import { indonesian } from '../src/locales/id'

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

  it('offers Take over only while someone else really has it, and says nothing about a free one', () => {
    const holders: ControlHolder[] = ['free', 'agent', 'you', 'elsewhere', 'reconnecting']
    expect(holders.filter(offersTakeOver)).toEqual(['agent', 'elsewhere'])
    expect(controlText('free', 'page')).toBeNull()
    expect(controlRowText('reconnecting', 'page')).toBeNull()
    expect(controlText('reconnecting', 'page')).toBe('Reconnecting…')
  })

  it('has every word in Indonesian', () => {
    for (const thing of ['page', 'computer', 'device'] as ControlledThing[])
      for (const holder of ['agent', 'you', 'elsewhere', 'reconnecting'] as ControlHolder[])
        expect(indonesian[controlText(holder, thing)!], `${holder} ${thing}`).toBeTruthy()
  })
})
