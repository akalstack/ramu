import { describe, expect, it } from 'vitest'
import { chipKeyEdit } from '../src/composer/ComposerInput'
import { secretReference } from '@ramu/shared/secrets'

const key = (name: string, extra: Partial<{ shiftKey: boolean; altKey: boolean }> = {}) => ({
  key: name,
  shiftKey: false,
  altKey: false,
  ...extra,
})
const at = (caret: number, end = caret) => ({ start: caret, end })

describe('composer keys around chips', () => {
  it('takes a chip whole with Backspace right after a picker inserted it, for every kind', () => {
    const secret = secretReference({ label: 'Token', file: '/data/secret-files/ab12', savedAs: 'TOKEN' })
    for (const inserted of ['@"repo/my file.ts" ', '@src/a.ts ', '$review ', '@opus-5.5 ', '/goal ', `${secret} `]) {
      const text = `${inserted}`
      expect(chipKeyEdit(text, at(text.length), key('Backspace'))).toMatchObject({ kind: 'text', value: '', caret: 0 })
    }
    expect(chipKeyEdit('/clear', at(6), key('Backspace'))).toMatchObject({ value: '', caret: 0 })
  })
  it('takes a chip whole with Delete before it and leaves one space between the words', () => {
    expect(chipKeyEdit('Ask $review now', at(4), key('Delete'))).toMatchObject({ value: 'Ask now', caret: 4 })
  })
  it('grows a selection over part of a chip, for deleting and for typing over it', () => {
    expect(chipKeyEdit('Ask @src/a.ts now', at(2, 7), key('Backspace'))).toMatchObject({ value: 'As now', caret: 2 })
    expect(chipKeyEdit('Ask @src/a.ts now', at(4, 7), key('x'))).toMatchObject({ value: 'Ask x now', caret: 5 })
  })
  it('steps over a chip with the arrow keys and leaves selection and plain text to the browser', () => {
    expect(chipKeyEdit('Ask @src/a.ts now', at(13), key('ArrowLeft'))).toEqual({ kind: 'caret', caret: 4 })
    expect(chipKeyEdit('Ask @src/a.ts now', at(4), key('ArrowRight'))).toEqual({ kind: 'caret', caret: 13 })
    expect(chipKeyEdit('Ask @src/a.ts now', at(13), key('ArrowLeft', { shiftKey: true }))).toBeNull()
    expect(chipKeyEdit('Ask @src/a.ts now', at(2), key('ArrowLeft'))).toBeNull()
  })
  it('keeps typing right after a chip apart from it, and leaves ordinary typing alone', () => {
    expect(chipKeyEdit('$review now', at(7), key('x'))).toMatchObject({ value: '$review x now', caret: 9 })
    expect(chipKeyEdit('$review now', at(8), key('x'))).toBeNull()
    expect(chipKeyEdit('$review now', at(7), key(' '))).toBeNull()
    expect(chipKeyEdit('/goal', at(5), key('s'))).toBeNull()
    expect(chipKeyEdit('plain words', at(5), key('Backspace'))).toBeNull()
  })
})
