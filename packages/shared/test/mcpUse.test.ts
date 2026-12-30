import { describe, expect, it } from 'vitest'
import {
  askingChoices,
  everyLogin,
  forLogin,
  foundPlace,
  FOUND_PLACE,
  importScope,
  leftWithoutLogin,
  loginsWaiting,
  mcpUsersText,
  ownCopyText,
  tidyLogins,
  toggleLogin,
} from '../src/mcpUse'
import {
  mcpSignInMark,
  mcpSignInsEnded,
  savedToolChoice,
  sharedToolChoice,
  toolChangesText,
  type McpConnectorManagement,
} from '../src/mcp'
import { AGENT_PROVIDERS } from '../src/providers/providers'

const t = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]))
const config = {
  'claude-code': { accounts: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] },
} as unknown as Parameters<typeof mcpUsersText>[1]

describe('which logins use a server', () => {
  it('is every login without a choice, and only the chosen ones with one', () => {
    const connection = { providers: ['claude-code' as const, 'codex' as const], logins: { 'claude-code': ['a'] } }
    expect(forLogin(connection, 'claude-code', 'a')).toBe(true)
    expect(forLogin(connection, 'claude-code', 'b')).toBe(false)
    expect(forLogin(connection, 'codex', 'added-later')).toBe(true)
    expect(forLogin(connection, 'cursor', 'a')).toBe(false)
  })

  it('narrows from every login, keeps the last one, and goes back to all', () => {
    const one = toggleLogin(undefined, 'claude-code', 'a')
    expect(one).toEqual({ 'claude-code': ['a'] })
    expect(toggleLogin(one, 'claude-code', 'a')).toEqual(one)
    expect(toggleLogin(one, 'claude-code', 'b')).toEqual({ 'claude-code': ['a', 'b'] })
    expect(everyLogin(one, 'claude-code')).toEqual({})
    expect(tidyLogins(['codex'], one)).toBeUndefined()
  })

  it('is off only when no agent has a login left', () => {
    expect(leftWithoutLogin({ providers: ['codex'], logins: { codex: [] } })).toBe(true)
    expect(leftWithoutLogin({ providers: ['codex', 'cursor'], logins: { codex: [] } })).toBe(false)
  })

  it('reads briefly in a row', () => {
    expect(mcpUsersText({ providers: [...AGENT_PROVIDERS] }, config, t)).toBe('Every agent')
    expect(
      mcpUsersText({ providers: ['codex', 'claude-code'], logins: { 'claude-code': ['a', 'b'] } }, config, t),
    ).toBe('Claude (2 of 4 logins), Codex')
  })
})

it('gives a login added later the tools every other one has, by the access mode', () => {
  const granted = [
    { provider: 'codex' as const, accountId: 'a', tools: [{ name: 'read', approval: 'connection' as const }] },
    {
      provider: 'codex' as const,
      accountId: 'b',
      tools: [
        { name: 'read', approval: 'always' as const },
        { name: 'write', approval: 'always' as const },
      ],
    },
  ]
  expect(askingChoices(granted)).toEqual({ read: 'ask' })
  const logins = ['a', 'b', 'c'].map((accountId) => ({ provider: 'codex' as const, accountId }))
  expect(loginsWaiting(granted, logins)).toEqual([logins[2]])
  expect(loginsWaiting([], logins)).toEqual([])
})

it('starts an import where each server was found', () => {
  const own = { user: true, projects: [] },
    site = { user: false, projects: [{ id: 'p', name: 'Site' }] }
  expect(foundPlace([own])).toBe('')
  expect(foundPlace([site])).toBe('p')
  expect(foundPlace([own, site])).toBe(FOUND_PLACE)
  expect(importScope(site, FOUND_PLACE, [])).toEqual({ hostWide: false, projectIds: ['p'] })
  expect(importScope(site, '', [])).toMatchObject({ hostWide: true, projectIds: [] })
})

it('says which agent keeps its own copy', () => {
  expect(ownCopyText({ own: [] }, t)).toBeNull()
  expect(ownCopyText({ own: ['codex'] }, t)).toContain('settings of Codex, and loaded from there')
})

describe('one choice for every tool', () => {
  const login = (...tools: [string, 'always' | 'connection'][]) => ({
    tools: tools.map(([name, approval]) => ({ name, approval })),
  })
  const follows = login(['read', 'always'], ['write', 'always'])
  const allowed = login(['read', 'connection'], ['write', 'connection'])
  const differs = login(['read', 'connection'], ['write', 'always'])

  it('is what they share, or mixed', () => {
    expect([[follows], [allowed], [differs], [follows, allowed], []].map(sharedToolChoice)).toEqual([
      'ask',
      'allow',
      'mixed',
      'mixed',
      null,
    ])
  })

  it('gives a tool added later what the others share, and keeps one turned off off', () => {
    expect(savedToolChoice('new', [allowed], [])).toBe('allow')
    expect(savedToolChoice('new', [follows], [])).toBe('ask')
    expect(savedToolChoice('new', [differs], [])).toBe('ask')
    expect(savedToolChoice('new', [allowed], ['new'])).toBe('off')
    expect(savedToolChoice('read', [differs], [])).toBe('allow')
  })

  it('reads an approval saved before the access modes as it was: a missing tool may have been turned off', () => {
    expect(savedToolChoice('read', [differs])).toBe('allow')
    expect(savedToolChoice('write', [differs])).toBe('ask')
    expect(savedToolChoice('missing', [differs])).toBe('off')
    expect(savedToolChoice('anything', undefined)).toBe('ask')
  })
})

describe('a server that changes', () => {
  const say = (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key]))
  type Entry = McpConnectorManagement['connections'][number]
  const entry = (id: string, more: Partial<Entry> = {}) =>
    ({ connection: { id, revision: 'r' }, status: 'sign-in-required', checkedAt: 1, ...more }) as Entry

  it('says in one line what changed, naming a few', () => {
    expect(toolChangesText({ catalogRevision: 'c', changed: ['a'], added: [], removed: ['b'] }, say)).toBe(
      'Changed: a · No longer there: b',
    )
    expect(
      toolChangesText({ catalogRevision: 'c', changed: [], added: ['a', 'b', 'c', 'd', 'e'], removed: [] }, say),
    ).toBe('New, off for now: a, b, c and 2 more')
  })

  it('ends only the sign-in that ended', () => {
    const open = { a: mcpSignInMark(entry('a')), b: mcpSignInMark(entry('b')), gone: 'x' }
    const { ended, still } = mcpSignInsEnded(open, [
      entry('a', { signingIn: true, checkedAt: 9 }),
      entry('b', { signingIn: false }),
    ])
    expect(ended.map((item) => item.connection.id)).toEqual(['b'])
    expect(Object.keys(still)).toEqual(['a'])
  })

  it('reads an older host by the server’s own state, and not by a check that is running', () => {
    const open = { a: mcpSignInMark(entry('a')) }
    for (const same of [entry('a'), entry('a', { status: 'connecting', checkedAt: null })])
      expect(mcpSignInsEnded(open, [same]).ended).toEqual([])
    expect(mcpSignInsEnded(open, [entry('a', { status: 'not-connected' })]).ended).toHaveLength(1)
  })
})
