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

it('gives a login added later the tools every other one has, each asking first', () => {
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
