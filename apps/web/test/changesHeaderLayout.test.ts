import { describe, expect, it } from 'vitest'
import { headerFolds } from '../src/changes/headerLayout'

describe('Changes toolbar', () => {
  it('shows everything in a wide pane', () => {
    expect(headerFolds(900)).toEqual({ gitWord: false, search: false, branch: false })
  })
  it('folds the word Git, then search, then the branch as the pane narrows', () => {
    const folded = [460, 459, 349, 299].map((width) => Object.values(headerFolds(width)).filter(Boolean).length)
    expect(folded).toEqual([0, 1, 2, 3])
    expect(headerFolds(349)).toEqual({ gitWord: true, search: true, branch: false })
  })
})
