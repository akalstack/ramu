import { describe, expect, it } from 'vitest'
import { DEFAULT_DARK, DEFAULT_LIGHT } from '../src/theme'
import { contrastRatio } from '../src/color'

describe('chat text contrast', () => {
  it('keeps dark body text soft (10:1 to 14:1) and secondary text readable (4.5:1 or more)', () => {
    const { canvas, text, textBody, muted, soft } = DEFAULT_DARK.colors
    for (const body of [text, textBody]) {
      const ratio = contrastRatio(body, canvas)
      expect(ratio).toBeGreaterThanOrEqual(10)
      expect(ratio).toBeLessThanOrEqual(14)
    }
    expect(contrastRatio(muted, canvas)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(soft, canvas)).toBeGreaterThanOrEqual(4.5)
  })

  it('never uses pure white text on the dark chat surface', () => {
    expect(DEFAULT_DARK.colors.text.toLowerCase()).not.toBe('#ffffff')
    expect(DEFAULT_DARK.colors.canvas.toLowerCase()).not.toMatch(/^#0[0-9a-f]{5}$/)
  })

  it('keeps light body text off pure black', () => {
    expect(DEFAULT_LIGHT.colors.text.toLowerCase()).not.toBe('#000000')
  })
})
