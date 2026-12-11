import { describe, expect, it } from 'vitest'
import {
  conflictGroup,
  dedupeKeys,
  duplicateKeys,
  mergeKeyedConflicts,
  ownLines,
  parseConflicts,
  resolveConflicts,
} from '../src/conflicts'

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
    expect(mergeKeyedConflicts(catalog(["  'B': 'b',"], ["  'C': 'c',", "  'B': 'b',"]), 'incoming')).toEqual({
      text: ['export const id = {', "  'A': 'a',", "  'B': 'b',", "  'C': 'c',", '}'].join('\n'),
      kept: 0,
    })
  })

  it('keeps main’s value for a key both sides gave different values, and counts it', () => {
    expect(mergeKeyedConflicts(catalog(["  'B': 'b',"], ["  'B': 'beh',"]), 'incoming')).toEqual({
      text: ['export const id = {', "  'A': 'a',", "  'B': 'beh',", '}'].join('\n'),
      kept: 1,
    })
    expect(mergeKeyedConflicts(catalog(["  'B': 'b',"], ["  'B': 'beh',"]), 'current')?.text).toContain("'B': 'b',")
  })

  it('leaves anything that is not one entry per line', () => {
    expect(mergeKeyedConflicts(catalog(['  call(),'], ["  'B': 'b',"]), 'incoming')).toBeNull()
    expect(mergeKeyedConflicts('no conflicts', 'incoming')).toBeNull()
  })
})

describe('duplicate keys in a keyed file', () => {
  const file = (entries: string[]) => ['export const id = {', ...entries, '}', ''].join('\n')

  it('finds a key given twice in one object, and not the same key in another object', () => {
    expect(duplicateKeys(file(["  'A': 'a',", "  'B': 'b',", "  'A': 'ah',"]))).toEqual([{ key: 'A', lines: [1, 3] }])
    const nested = ['const x = {', '  en: {', "    'A': 'a',", '  },', '  id: {', "    'A': 'a',", '  },', '}'].join(
      '\n',
    )
    expect(duplicateKeys(nested)).toEqual([])
  })

  it('keeps main’s value once and counts the keys whose values differed', () => {
    const merged = file(["  'A': 'a',", "  'B': 'mine',", "  'C': 'c',", "  'B': 'main',", "  'C': 'c',"])
    const main = file(["  'A': 'a',", "  'B': 'main',"])
    expect(dedupeKeys(merged, main)).toEqual({
      text: file(["  'A': 'a',", "  'C': 'c',", "  'B': 'main',"]),
      removed: 2,
      kept: 1,
    })
  })

  it('keeps the first entry when main does not have the key', () => {
    expect(dedupeKeys(file(["  'B': 'one',", "  'B': 'two',"]), null)).toEqual({
      text: file(["  'B': 'one',"]),
      removed: 1,
      kept: 1,
    })
    expect(dedupeKeys(file(["  'B': 'one',"]), null)).toMatchObject({ removed: 0 })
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
