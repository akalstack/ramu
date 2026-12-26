import { describe, expect, it } from 'vitest'
import { changeToStep, diffStepTarget, fileToStep } from '../src/git/diffSteps'

/** A stand-in element: the selectors it sits inside, and whether it is shown. */
const node = (inside: string[] = [], shown = true) => ({
  closest: (selector: string) => selector.split(', ').some((part) => inside.includes(part)) || null,
  checkVisibility: () => shown,
  children: new Set<unknown>(),
  contains(other: unknown) {
    return other === this || this.children.has(other)
  },
})

describe('diff step target', () => {
  it('steps the diff holding focus, else the first one shown', () => {
    const hidden = node([], false),
      first = node(),
      second = node()
    const button = node()
    second.children.add(button)
    expect(diffStepTarget([hidden, first, second], null)).toBe(first)
    expect(diffStepTarget([hidden, first, second], button)).toBe(second)
    expect(diffStepTarget([hidden], null)).toBeUndefined()
  })

  it('leaves the keys to a field being typed in, but not to the diff’s own editor', () => {
    const diff = node()
    expect(diffStepTarget([diff], node(['textarea']))).toBeUndefined()
    expect(diffStepTarget([diff], node(['[contenteditable="true"]']))).toBeUndefined()
    expect(diffStepTarget([diff], node(['textarea', '.monaco-diff-editor']))).toBe(diff)
    // A comment being written inside the diff keeps ⌥↑/⌥↓ for its caret.
    expect(diffStepTarget([diff], node(['textarea', '.monaco-diff-editor', '.review-inline-zone']))).toBeUndefined()
  })
})

describe('the change a step goes to', () => {
  // Distances below the line being read, with room for 500 px under it.
  const step = (tops: number[], last: number, direction: 'next' | 'previous') =>
    changeToStep(tops, last, 500, direction)

  it('goes to the neighbour of the change last stepped to while that still shows', () => {
    expect(step([40, 120, 300], 0, 'next')).toBe(1)
    expect(step([40, 120, 300], 1, 'next')).toBe(2)
    expect(step([40, 120, 300], 1, 'previous')).toBe(0)
  })

  it('starts again from where the reader scrolled to', () => {
    expect(step([-900, -400, 200, 700], 0, 'next')).toBe(2)
    expect(step([-900, -400, 200, 700], 3, 'previous')).toBe(1)
    expect(step([-900, -400, 200, 700], -1, 'next')).toBe(2)
    // Read past its start, a long change is gone back to before the one above it.
    expect(step([-900, -400, 700], 1, 'previous')).toBe(1)
  })

  it('leaves the file once nothing is left that way', () => {
    expect(step([40, 120], 1, 'next')).toBeNull()
    expect(step([40, 120], 0, 'previous')).toBeNull()
    expect(step([-900, -400], -1, 'next')).toBeNull()
    expect(step([40, 120], -1, 'previous')).toBeNull()
    expect(step([], -1, 'next')).toBeNull()
  })
})

describe('the file a step goes on to', () => {
  const files = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
  const none = new Set<string>()

  it('is the neighbour, and none past either end', () => {
    expect(fileToStep(files, none, 'a', 'next')).toBe('b')
    expect(fileToStep(files, none, 'c', 'previous')).toBe('b')
    expect(fileToStep(files, none, 'd', 'next')).toBeNull()
    expect(fileToStep(files, none, 'a', 'previous')).toBeNull()
    expect(fileToStep(files, none, 'gone', 'next')).toBeNull()
  })

  it('passes over viewed files, unless a viewed one is being read again', () => {
    expect(fileToStep(files, new Set(['b', 'c']), 'a', 'next')).toBe('d')
    expect(fileToStep(files, new Set(['b', 'c', 'd']), 'a', 'next')).toBeNull()
    expect(fileToStep(files, new Set(['a', 'b', 'c', 'd']), 'a', 'next')).toBe('b')
  })
})
