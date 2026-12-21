import { describe, expect, it } from 'vitest'
import { COMPACT_HEADER_PX, compactHeader } from '../src/changes/headerLayout'

describe('Changes header layout', () => {
  it('folds the view options into the menu below the threshold, as at a 480px pane', () => {
    expect(compactHeader(480)).toBe(true)
    expect(compactHeader(COMPACT_HEADER_PX - 1)).toBe(true)
  })
  it('keeps every action inline in a wide pane', () => {
    expect(compactHeader(COMPACT_HEADER_PX)).toBe(false)
    expect(compactHeader(900)).toBe(false)
  })
})
