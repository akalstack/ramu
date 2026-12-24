import { expect, it, vi } from 'vitest'
import { clipText, clipTextEnd } from '../src/text'

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

it('keeps whole characters at either end of a cut', () => {
  const text = `ab😀cd👨‍👩‍👧‍👦ef`
  for (let max = 1; max < text.length; max++) {
    expect(clipText(text, max)).not.toMatch(LONE_SURROGATE)
    expect(clipTextEnd(text, max)).not.toMatch(LONE_SURROGATE)
    expect(clipTextEnd(text, max).length).toBeLessThanOrEqual(max)
    expect(text.endsWith(clipTextEnd(text, max))).toBe(true)
  }
  expect(clipTextEnd(text, 2)).toBe('ef')
  expect(clipTextEnd('short', 10)).toBe('short')
})

it('cuts plain text where whole characters end, as segmenting it would', () => {
  const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  const text = 'a\r\nb e\u0301 \r\r\n\n1\uFE0F\u20E3 #x\t\u200Dy 😀z\u0000'.repeat(3)
  const ends = [0, ...Array.from(segments.segment(text), ({ index, segment }) => index + segment.length)]
  for (let max = 1; max < text.length; max++) {
    expect(clipText(text, max)).toBe(
      text.slice(
        0,
        ends.findLast((end) => end <= max),
      ),
    )
    expect(clipTextEnd(text, max)).toBe(text.slice(ends.find((end) => end >= text.length - max)))
  }
})

it('loads and keeps surrogate pairs whole where Intl.Segmenter is missing, as on the phone', async () => {
  vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined })
  vi.resetModules()
  try {
    const text = await import('../src/text')
    expect(text.clipText('ab😀cd', 3)).toBe('ab')
    expect(text.clipText('ab😀cd', 4)).toBe('ab😀')
    expect(text.clipTextEnd('ab😀cd', 3)).toBe('cd')
  } finally {
    vi.unstubAllGlobals()
    vi.resetModules()
  }
})
