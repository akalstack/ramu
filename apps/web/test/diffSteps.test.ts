import { describe, expect, it } from 'vitest'
import { diffStepTarget } from '../src/git/diffSteps'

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
