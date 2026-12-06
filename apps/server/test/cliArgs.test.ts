import { describe, expect, it } from 'vitest'
import { checkArgs, splitGlobalFlags } from '../src/cli/shared'

describe('ramu global flags', () => {
  it('takes them from anywhere, in either form, and leaves the command its own words', () => {
    expect(
      splitGlobalFlags(['devices', '--data-dir', '/p', 'revoke', '--listen=7788', 'abc', '--private-network']),
    ).toEqual({
      globals: { 'data-dir': '/p', listen: '7788', 'private-network': true },
      rest: ['devices', 'revoke', 'abc'],
    })
  })

  it('keeps everything after -- for the command', () => {
    expect(splitGlobalFlags(['thread', 'start', '--', '--data-dir', 'x']).rest).toEqual([
      'thread',
      'start',
      '--',
      '--data-dir',
      'x',
    ])
  })

  it('refuses a missing value and a value on a switch', () => {
    expect(() => splitGlobalFlags(['--data-dir'])).toThrow('--data-dir needs a value')
    expect(() => splitGlobalFlags(['--data-dir', '--json'])).toThrow('--data-dir needs a value')
    expect(() => splitGlobalFlags(['--discoverable=yes'])).toThrow('--discoverable takes no value')
  })
})

describe('ramu command arguments', () => {
  const args = {
    id: { type: 'positional' },
    json: { type: 'boolean' },
    'private-network': { type: 'boolean' },
    role: { type: 'string', alias: 'r' },
  } as const

  it('accepts what the command declares', () => {
    expect(checkArgs(['abc', '--json', '--role', 'viewer'], args, false)).toBeNull()
    expect(checkArgs(['abc', '--role=viewer', '-r', 'owner', '--no-private-network'], args, false)).toBeNull()
  })

  it('names a mistyped flag instead of reading the next word as its value', () => {
    expect(checkArgs(['--jsn', 'abc'], args, false)).toBe('unknown option --jsn')
    expect(checkArgs(['--no-json=1'], args, false)).toBeNull()
    expect(checkArgs(['--no-role'], args, false)).toBe('unknown option --no-role')
  })

  it('refuses a missing value and words too many, unless the last positional takes the rest', () => {
    expect(checkArgs(['abc', '--role'], args, false)).toBe('--role needs a value')
    expect(checkArgs(['abc', 'extra'], args, false)).toBe('unexpected argument "extra"')
    expect(checkArgs(['abc', 'more', 'words'], args, true)).toBeNull()
    expect(checkArgs(['abc', '--', '--json'], args, false)).toBe('unexpected argument "--json"')
  })
})
