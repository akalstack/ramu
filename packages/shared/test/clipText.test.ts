import { expect, it, vi } from 'vitest'
import { clipText, clipTextEnd, clipTextMiddle } from '../src/text'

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

it('keeps the start and end of a long name around an ellipsis, within the limit', () => {
  const a = clipTextMiddle('worktree-agent-a93e26e0e2c4f1b7d9', 24)
  const b = clipTextMiddle('worktree-agent-ae17530f3b13c5d2e8', 24)
  expect(a).toBe('worktree-agen…e2c4f1b7d9')
  expect(a.length).toBeLessThanOrEqual(24)
  expect(a).not.toBe(b)
  expect(clipTextMiddle('main', 24)).toBe('main')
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
