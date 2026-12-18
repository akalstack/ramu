import { describe, expect, it } from 'vitest'
import { DEFAULT_DARK, DEFAULT_LIGHT } from '../src/theme'
import { contrastRatio } from '../src/color'

describe('chat text contrast', () => {
  it('keeps dark body text soft (10:1 to 16.5:1, under pure white at 19:1) and secondary text readable (4.5:1 or more)', () => {
    const { window: canvas, text, textBody, muted, soft } = DEFAULT_DARK.colors
    for (const body of [text, textBody]) {
      const ratio = contrastRatio(body, canvas)
      expect(ratio).toBeGreaterThanOrEqual(10)
      expect(ratio).toBeLessThanOrEqual(16.5)
    }
    expect(contrastRatio(muted, canvas)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(soft, canvas)).toBeGreaterThanOrEqual(4.5)
  })

  it('never uses pure white text on the dark chat surface', () => {
    expect(DEFAULT_DARK.colors.text.toLowerCase()).not.toBe('#ffffff')
  })

  it('keeps secondary text at AA on every dark surface', () => {
    const { window, canvas, raised, muted, placeholder } = DEFAULT_DARK.colors
    for (const bg of [window, canvas, raised]) {
      expect(contrastRatio(muted, bg)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(placeholder, bg)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps light body text off pure black', () => {
    expect(DEFAULT_LIGHT.colors.text.toLowerCase()).not.toBe('#000000')
  })
})
