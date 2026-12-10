import { describe, expect, it } from 'vitest'
import {
  promptHistory,
  readRememberedPrompts,
  rememberPrompt,
  stepPromptHistory,
  type PromptRecall,
} from '../src/chat/promptHistory'
import { withHiddenContext } from '../src/chat/visibleMessage'

describe('promptHistory', () => {
  it('lists what the person typed, newest first, once each, without hidden context', () => {
    expect(
      promptHistory([
        'Fix the login bug',
        withHiddenContext('Run the tests', 'Files: a.ts'),
        '<ramu-session-guidance>tools</ramu-session-guidance>\nShip it',
        '  ',
        'Fix the login bug',
      ]),
    ).toEqual(['Fix the login bug', 'Ship it', 'Run the tests'])
  })

  it('keeps only the newest entries', () => {
    expect(promptHistory(['a', 'b', 'c'], 2)).toEqual(['c', 'b'])
  })
})

describe('stepPromptHistory', () => {
  const history = ['newest', 'middle\nsecond line', 'oldest']
  const up = (value: string, recall: PromptRecall | null, caret = 0) =>
    stepPromptHistory(history, recall, { direction: 'older', value, caret })
  const down = (value: string, recall: PromptRecall | null, caret = value.length) =>
    stepPromptHistory(history, recall, { direction: 'newer', value, caret })

  it('starts from an empty box and walks back to the oldest, then stops', () => {
    const first = up('', null)
    expect(first).toEqual({ value: 'newest', recall: { index: 0, draft: '' } })
    const second = up(first!.value, first!.recall)
    expect(second?.value).toBe('middle\nsecond line')
    const third = up(second!.value, second!.recall)
    expect(third?.value).toBe('oldest')
    expect(up(third!.value, third!.recall)).toBeNull()
  })

  it('walks forward and ends on the draft that was there before', () => {
    const start = up(' \n', null)
    expect(start?.recall).toEqual({ index: 0, draft: ' \n' })
    const back = up(start!.value, start!.recall)
    const forward = down(back!.value, back!.recall)
    expect(forward).toEqual({ value: 'newest', recall: { index: 0, draft: ' \n' } })
    expect(down(forward!.value, forward!.recall)).toEqual({ value: ' \n', recall: null })
  })

  it('does nothing over typed text, an edited entry or with no history', () => {
    expect(up('my draft', null)).toBeNull()
    expect(up('newest edited', { index: 0, draft: '' })).toBeNull()
    expect(down('newest edited', { index: 0, draft: '' })).toBeNull()
    expect(down('', null)).toBeNull()
    expect(stepPromptHistory([], null, { direction: 'older', value: '', caret: 0 })).toBeNull()
  })

  it('leaves the caret to move between the lines of a recalled entry', () => {
    const recall = { index: 1, draft: '' }
    const value = 'middle\nsecond line'
    expect(up(value, recall, value.length)).toBeNull()
    expect(up(value, recall, 3)?.value).toBe('oldest')
    expect(down(value, recall, 3)).toBeNull()
    expect(down(value, recall, value.length)?.value).toBe('newest')
  })

  it('treats an entry the list no longer holds at that place as edited text', () => {
    expect(up('newest', { index: 2, draft: '' })).toBeNull()
  })
})

describe('remembered first messages', () => {
  it('puts a sent message first, once, without hidden context', () => {
    expect(rememberPrompt(['b', 'a'], withHiddenContext('a', 'issue'))).toEqual(['a', 'b'])
    expect(rememberPrompt(['a'], '   ')).toEqual(['a'])
  })

  it('keeps the newest thirty and skips one too long to keep', () => {
    const many = Array.from({ length: 30 }, (_, index) => `p${index}`)
    expect(rememberPrompt(many, 'new')).toHaveLength(30)
    expect(rememberPrompt(many, 'new')[0]).toBe('new')
    expect(rememberPrompt(['a'], 'x'.repeat(20_001))).toEqual(['a'])
  })

  it('reads stored lists defensively', () => {
    expect(readRememberedPrompts(null)).toEqual([])
    expect(readRememberedPrompts('not json')).toEqual([])
    expect(readRememberedPrompts('{"a":1}')).toEqual([])
    expect(readRememberedPrompts('["a", 2, "", "b"]')).toEqual(['a', 'b'])
  })
})
