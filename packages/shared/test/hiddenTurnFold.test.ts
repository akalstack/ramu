import { describe, expect, it } from 'vitest'
import { asksPerson, foldedNotes } from '../src/chat/hiddenTurnFold'

type Row = { kind: 'text' | 'tool'; text?: string }
const text = (value: string): Row => ({ kind: 'text', text: value })
const tool: Row = { kind: 'tool' }
const is = {
  reply: (row: Row) => row.kind === 'text',
  text: (row: Row) => row.text ?? '',
  calls: (row: Row) => row.kind === 'tool',
}

describe('foldedNotes', () => {
  it('folds every note before the final answer of a finished turn', () => {
    const [a, b, answer] = [text('First I check.'), text('Then I fix.'), text('Done.')]
    const notes = foldedNotes([a, tool, b, tool, answer], is, true)
    expect([...notes]).toEqual([a, b])
  })

  it('keeps a run of replies at the end together as the answer', () => {
    const [note, one, two] = [text('Checking.'), text('Part one.'), text('Part two.')]
    expect([...foldedNotes([note, tool, one, two], is, true)]).toEqual([note])
  })

  it('has nothing to fold in a turn with a single message or no calls', () => {
    expect(foldedNotes([tool, text('Done.')], is, true).size).toBe(0)
    expect(foldedNotes([text('Hi.'), text('Again.')], is, true).size).toBe(0)
  })

  it('never folds a note that asks the person something', () => {
    const [ask, plain] = [text('Which branch should I use?'), text('Checking.')]
    expect([...foldedNotes([ask, tool, plain, tool, text('Done.')], is, true)]).toEqual([plain])
  })

  it('folds nothing while the turn is running', () => {
    expect(foldedNotes([text('Checking.'), tool, text('Working.')], is, false).size).toBe(0)
  })
})

describe('asksPerson', () => {
  it('reads a question in the last paragraph, through trailing markdown', () => {
    expect(asksPerson('Done. Should I merge it?')).toBe(true)
    expect(asksPerson('**Merge now?**')).toBe(true)
    expect(asksPerson('Why? Because it failed.')).toBe(false)
    expect(asksPerson('I checked it.')).toBe(false)
  })
})
