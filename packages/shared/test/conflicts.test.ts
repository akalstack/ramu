import { describe, expect, it } from 'vitest'
import { conflictGroup, mergeKeyedConflicts, ownLines, parseConflicts, resolveConflicts } from '../src/conflicts'

const file = [
  'keep 1',
  '<<<<<<< HEAD',
  'mine A',
  '=======',
  'theirs A',
  '>>>>>>> feature',
  'keep 2',
  '<<<<<<< HEAD',
  'mine B',
  '||||||| base',
  'original B',
  '=======',
  'theirs B',
  'theirs B2',
  '>>>>>>> feature',
  'keep 3',
  '',
].join('\n')

describe('conflict markers', () => {
  it('reads each conflict with its sides, base and labels', () => {
    const hunks = parseConflicts(file)
    expect(hunks).toHaveLength(2)
    expect(hunks[0]).toMatchObject({ index: 0, line: 1, current: ['mine A'], base: null, incoming: ['theirs A'] })
    expect(hunks[0]).toMatchObject({ currentLabel: 'HEAD', incomingLabel: 'feature' })
    expect(hunks[1]).toMatchObject({ current: ['mine B'], base: ['original B'], incoming: ['theirs B', 'theirs B2'] })
  })

  it('keeps one side of one conflict, or of all, and leaves the rest of the file as it was', () => {
    const one = resolveConflicts(file, new Map([[1, 'incoming']]))
    expect(one).toContain('<<<<<<< HEAD\nmine A')
    expect(one).toContain('keep 2\ntheirs B\ntheirs B2\nkeep 3\n')
    expect(parseConflicts(one)).toHaveLength(1)
    expect(resolveConflicts(file, 'current')).toBe('keep 1\nmine A\nkeep 2\nmine B\nkeep 3\n')
    expect(resolveConflicts(file, 'both')).toBe(
      'keep 1\nmine A\ntheirs A\nkeep 2\nmine B\ntheirs B\ntheirs B2\nkeep 3\n',
    )
  })

  it('keeps Windows line endings and ignores unfinished markers', () => {
    const crlf = file.replace(/\n/g, '\r\n')
    expect(resolveConflicts(crlf, 'current')).toBe('keep 1\r\nmine A\r\nkeep 2\r\nmine B\r\nkeep 3\r\n')
    expect(parseConflicts('<<<<<<< HEAD\nonly one side\n')).toEqual([])
    expect(parseConflicts('a\n=======\nb')).toEqual([])
  })
})

describe('ownLines', () => {
  it('marks the lines only this side has, counting repeats', () => {
    expect(ownLines(['a', 'b', 'c'], ['a', 'x', 'c'])).toEqual([false, true, false])
    // The other side has one closing brace, so this side's second one is its own.
    expect(ownLines(['}', '}'], ['}'])).toEqual([false, true])
    expect(ownLines([], ['a'])).toEqual([])
    expect(ownLines(['a'], [])).toEqual([true])
  })
})

describe('mergeKeyedConflicts', () => {
  const catalog = (current: string[], incoming: string[]) =>
    [
      'export const id = {',
      "  'A': 'a',",
      '<<<<<<< HEAD',
      ...current,
      '=======',
      ...incoming,
      '>>>>>>> main',
      '}',
    ].join('\n')

  it('keeps the keys both sides added, current first', () => {
    expect(mergeKeyedConflicts(catalog(["  'B': 'b',"], ["  'C': 'c',", "  'B': 'b',"]))).toBe(
      ['export const id = {', "  'A': 'a',", "  'B': 'b',", "  'C': 'c',", '}'].join('\n'),
    )
  })

  it('leaves a key both sides gave different values to', () => {
    expect(mergeKeyedConflicts(catalog(["  'B': 'b',"], ["  'B': 'beh',"]))).toBeNull()
  })

  it('leaves anything that is not one entry per line', () => {
    expect(mergeKeyedConflicts(catalog(['  call(),'], ["  'B': 'b',"]))).toBeNull()
    expect(mergeKeyedConflicts('no conflicts')).toBeNull()
  })
})

describe('conflictGroup', () => {
  it('needs the person and offers every file a side while markers are left', () => {
    expect(conflictGroup(3, 1)).toEqual({ left: 2, needsYou: true, resolveAll: true, stageResolved: true })
    expect(conflictGroup(2, 0)).toEqual({ left: 2, needsYou: true, resolveAll: true, stageResolved: false })
  })

  it('offers only staging once no file has markers, so a side cannot overwrite the resolution', () => {
    expect(conflictGroup(6, 6)).toEqual({ left: 0, needsYou: false, resolveAll: false, stageResolved: true })
  })
})
