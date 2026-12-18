import { describe, expect, it } from 'vitest'
import { mayClosePeek, mayOpenPeek, nextPeekPhase } from '../src/navigation/peekRules'

describe('sidebar peek', () => {
  it('opens only for a resting mouse while enabled', () => {
    expect(mayOpenPeek({ enabled: true, pointerType: 'mouse', buttons: 0 })).toBe(true)
    expect(mayOpenPeek({ enabled: false, pointerType: 'mouse', buttons: 0 })).toBe(false)
    expect(mayOpenPeek({ enabled: true, pointerType: 'touch', buttons: 0 })).toBe(false)
    expect(mayOpenPeek({ enabled: true, pointerType: 'pen', buttons: 0 })).toBe(false)
    expect(mayOpenPeek({ enabled: true, pointerType: 'mouse', buttons: 1 })).toBe(false)
  })

  it('closes only once the pointer is out and nothing holds it open', () => {
    expect(mayClosePeek({ pointerInside: false, menuOpen: false, dragging: false })).toBe(true)
    expect(mayClosePeek({ pointerInside: true, menuOpen: false, dragging: false })).toBe(false)
    expect(mayClosePeek({ pointerInside: false, menuOpen: true, dragging: false })).toBe(false)
    expect(mayClosePeek({ pointerInside: false, menuOpen: false, dragging: true })).toBe(false)
  })

  it('moves closed, open, closing and back, and docking ends it at once', () => {
    expect(nextPeekPhase('closed', 'open')).toBe('open')
    expect(nextPeekPhase('open', 'close')).toBe('closing')
    expect(nextPeekPhase('closed', 'close')).toBe('closed')
    expect(nextPeekPhase('closing', 'open')).toBe('open')
    expect(nextPeekPhase('closing', 'finished')).toBe('closed')
    expect(nextPeekPhase('open', 'finished')).toBe('open')
    expect(nextPeekPhase('open', 'dock')).toBe('closed')
    expect(nextPeekPhase('closing', 'dock')).toBe('closed')
  })
})
