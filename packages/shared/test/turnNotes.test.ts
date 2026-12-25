import { describe, expect, it } from 'vitest'
import {
  answered,
  earlierStepsLabel,
  isNote,
  noteRow,
  noteRows,
  runningNotes,
  stepCount,
  type StepKinds,
} from '../src/chat/turnNotes'
import { outcomeHeadline, turnOutcome } from '../src/chat/turnHeadline'
import { translate } from '../src/i18n'

/** A step written as its text, or `#n` for a run of n calls. */
const is: StepKinds<string> = {
  reply: (item) => !item.startsWith('#') && !item.startsWith('.'),
  text: (item) => item,
  calls: (item) => (item.startsWith('#') ? Number(item.slice(1)) : 0),
}
const long = ['a', '#1', 'b', '#2', 'c', '#1', 'd', '#1', 'e', '#1']

describe('runningNotes', () => {
  it('knows a note only once a call follows it and the next reply begins', () => {
    expect([...runningNotes(['a'], is).quiet]).toEqual([])
    expect([...runningNotes(['a', '#1'], is).quiet]).toEqual([])
    expect([...runningNotes(['a', '#1', 'b'], is).quiet]).toEqual(['a'])
  })

  it('leaves replies with no call between them at full strength together', () => {
    expect([...runningNotes(['a', '#1', 'b', 'c'], is).quiet]).toEqual(['a'])
    expect([...runningNotes(['a', 'b'], is).quiet]).toEqual([])
  })

  it('folds from the third newest note once at least two are older', () => {
    expect(runningNotes(long.slice(0, 8), is).from).toBe(0)
    expect(runningNotes(long, is).from).toBe(long.indexOf('c'))
  })

  it('stays where it was while the reader is away', () => {
    expect(runningNotes([...long, 'f', '#1'], is, 0).from).toBe(0)
    expect(runningNotes([...long, 'f', '#1'], is, long.indexOf('c')).from).toBe(long.indexOf('c'))
    expect(runningNotes([...long, 'f', '#1'], is).from).toBe(long.indexOf('d'))
  })
})

describe('noteRows', () => {
  it('makes a row only of a note a call followed', () => {
    expect([...noteRows(['a', '#1', 'b'], is)]).toEqual(['a'])
    expect([...noteRows(['a', '.thought', 'b', '#1'], is)]).toEqual(['a', 'b'])
    expect([...noteRows(['a'], is)]).toEqual([])
  })

  it('keeps what is for the person a reply', () => {
    const full = [
      'Which branch?',
      '| a | b |\n|---|---|\n| 1 | 2 |',
      'Here:\n```ts\nx\n```',
      '![shot](/tmp/a.png)',
      'See https://example.com/pull/3',
      'Report: [report.html](/tmp/report.html)',
      '[Thread](ramu-thread:abc)',
    ]
    for (const text of full) expect(isNote(text, is), text).toBe(false)
    for (const text of ['Reading `a.ts` now.', 'Fixing [a.ts](/p/a.ts:12) first.', '- one\n- two'])
      expect(isNote(text, is), text).toBe(true)
  })

  it('makes no other note a row while the reader is away', () => {
    expect([...noteRows(['a', '#1', 'b', '#1'], is, (item) => item === 'a')]).toEqual(['a'])
  })

  it('shows a short note whole and the opening of a long one', () => {
    expect(noteRow(' Checking. ')).toEqual({ text: 'Checking.', opening: null })
    const long = noteRow(`First **line**.\n\n${'word '.repeat(200)}`)
    expect(long.opening).toMatch(/^First line\. word/)
    expect(long.opening!.length).toBeLessThan(long.text.length)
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
