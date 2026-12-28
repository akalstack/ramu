import { describe, expect, it } from 'vitest'
import { answered, earlierStepsLabel, openNotesFrom, stepCount, type StepKinds } from '../src/chat/turnNotes'
import { outcomeHeadline, turnOutcome } from '../src/chat/turnHeadline'
import { translate } from '../src/i18n'

/** A step written as its text, or `#n` for a run of n calls. */
const is: StepKinds<string> = {
  reply: (item) => !item.startsWith('#') && !item.startsWith('.'),
  text: (item) => item,
  calls: (item) => (item.startsWith('#') ? Number(item.slice(1)) : 0),
}
const long = ['a', '#1', 'b', '#2', 'c', '#1', 'd', '#1', 'e', '#1']

describe('openNotesFrom', () => {
  it('folds from the third newest note once at least two are older', () => {
    expect(openNotesFrom(long.slice(0, 8), is)).toBe(0)
    expect(openNotesFrom(long, is)).toBe(long.indexOf('c'))
  })

  it('stays where it was while the reader is away', () => {
    expect(openNotesFrom([...long, 'f', '#1'], is, 0)).toBe(0)
    expect(openNotesFrom([...long, 'f', '#1'], is, long.indexOf('c'))).toBe(long.indexOf('c'))
    expect(openNotesFrom([...long, 'f', '#1'], is)).toBe(long.indexOf('d'))
  })
})

it('tells an answer from a note the turn ended on', () => {
  expect(answered(['a', '#1', 'Done.'], is)).toBe(true)
  expect(answered(['a', '#1', 'Done.', '.memory'], is)).toBe(true)
  expect(answered(['a', '#1'], is)).toBe(false)
  expect(answered(['#1'], is)).toBe(false)
})

it('counts notes and calls as the steps a fold holds', () => {
  expect(stepCount(['a', '.thought', '#3', 'b'], is)).toBe(5)
  const id = (text: string, values?: Record<string, string>) => translate('id', text, values)
  expect(earlierStepsLabel(8, id)).toBe('8 langkah sebelumnya')
  expect(earlierStepsLabel(1, id)).toBe('1 langkah sebelumnya')
})

describe('a turn that ended mid-work with nothing reported', () => {
  const cut = { unreported: true, answered: false }
  it('says what ended it when that is known', () => {
    expect(turnOutcome({ ...cut, nextMessage: true })).toBe('continued')
    expect(turnOutcome({ ...cut, isLast: true, threadState: 'restored' })).toBe('interrupted')
    expect(turnOutcome({ ...cut, isLast: true, threadState: 'idle' })).toBe('worked')
    expect(turnOutcome({ unreported: true, answered: true, nextMessage: true })).toBe('worked')
    expect(turnOutcome({ ...cut, endedStopped: true, nextMessage: true })).toBe('stopped')
  })

  it('has plain words in both languages', () => {
    const say = (language: 'en' | 'id') => (text: string, values?: Record<string, string>) =>
      translate(language, text, values)
    expect(outcomeHeadline('interrupted', say('en'), '4m')).toBe('Interrupted after 4m')
    expect(outcomeHeadline('interrupted', say('en'))).toBe('Interrupted')
    expect(outcomeHeadline('continued', say('en'), '4m')).toBe('Continued with your next message')
    expect(outcomeHeadline('interrupted', say('id'), '4m')).toBe('Terhenti setelah 4m')
    expect(outcomeHeadline('continued', say('id'))).toBe('Dilanjutkan dengan pesanmu berikutnya')
  })
})
