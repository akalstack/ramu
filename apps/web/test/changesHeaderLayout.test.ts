import { describe, expect, it } from 'vitest'
import { actionLabelFits, headerFolds } from '../src/changes/headerLayout'

describe('Changes toolbar', () => {
  it('shows everything in a wide pane', () => {
    expect(headerFolds(900)).toEqual({ gitWord: false, search: false, branch: false })
  })
  it('folds the word Git, then search, then the branch as the pane narrows', () => {
    const folded = [460, 459, 349, 299].map((width) => Object.values(headerFolds(width)).filter(Boolean).length)
    expect(folded).toEqual([0, 1, 2, 3])
    expect(headerFolds(349)).toEqual({ gitWord: true, search: true, branch: false })
  })
  it('keeps the words of the next step only where they leave room for the branches', () => {
    expect([900, 560, 559].map((width) => actionLabelFits(width, false))).toEqual([true, true, false])
    // Compared branches share the row from 620 pixels, and have one of their own below it.
    expect([800, 700, 600].map((width) => actionLabelFits(width, true))).toEqual([true, false, true])
  })
})
