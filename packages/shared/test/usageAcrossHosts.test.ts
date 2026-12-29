import { expect, it } from 'vitest'
import {
  chosenFirst,
  hostLine,
  limitsFirst,
  limitStanding,
  loginRows,
  loginsAcrossHosts,
  loginsWithRoom,
  peakOf,
  providerLoginRows,
  usageWarning,
} from '../src/usageAcrossHosts'
import type { UsageReading } from '../src/types'

const reading = (accountId: string | undefined, usedPercent: number, updatedAt: number): UsageReading => ({
  provider: 'claude-code',
  ...(accountId ? { accountId } : {}),
  window: 'weekly',
  usedPercent,
  status: 'ok',
  updatedAt,
})

it('shows a login used on two hosts once, with its newest reading', () => {
  const logins = loginsAcrossHosts([
    {
      hostId: 'a',
      host: 'Mac',
      readings: [reading(undefined, 40, 1)],
      emails: { 'claude-code': { default: 'Me@x.io' } },
    },
    {
      hostId: 'b',
      host: 'vps',
      readings: [reading('acc-9', 55, 2)],
      emails: { 'claude-code': { 'acc-9': 'me@x.io' } },
    },
  ])
  expect(logins).toHaveLength(1)
  expect(logins[0]).toMatchObject({
    email: 'me@x.io',
    hosts: ['Mac', 'vps'],
    places: [
      { hostId: 'a', accountId: 'default' },
      { hostId: 'b', accountId: 'acc-9' },
    ],
  })
  expect(peakOf(logins[0]!)?.usedPercent).toBe(55)
})

it('never merges logins no host can name, even when their limits look the same', () => {
  const at = (accountId: string | undefined, usedPercent: number) => ({
    ...reading(accountId, usedPercent, 1_000),
    window: 'five_hour' as const,
    resetsAt: 7_000_000,
  })
  const logins = loginsAcrossHosts([
    { hostId: 'a', host: 'Mac', readings: [at(undefined, 87)], emails: { 'claude-code': { default: 'me@x.io' } } },
    { hostId: 'b', host: 'mini', readings: [at(undefined, 87)], emails: {} },
  ])
  expect(logins.map((login) => [login.email, login.hosts])).toEqual([
    ['me@x.io', ['Mac']],
    [null, ['mini']],
  ])
})

it('lists a login it cannot match by host, never adding percentages', () => {
  const logins = loginsAcrossHosts([
    { hostId: 'a', host: 'Mac', readings: [reading(undefined, 40, 1)], emails: {} },
    { hostId: 'b', host: 'vps', readings: [reading(undefined, 10, 1)], emails: {} },
  ])
  expect(logins.map((login) => [login.hosts, peakOf(login)?.usedPercent])).toEqual([
    [['Mac'], 40],
    [['vps'], 10],
  ])
})

const hostLogins = (hostId: string, readings: UsageReading[], emails: Record<string, string>, accountId?: string) => ({
  hostId,
  host: hostId.toUpperCase(),
  readings,
  emails: { 'claude-code': emails },
  config: accountId ? { 'claude-code': { binary: 'claude', accountId } } : undefined,
})

it('marks the login threads use, on the current host or on any host', () => {
  const hosts = [
    hostLogins('a', [reading(undefined, 30, 1), reading('acc-2', 90, 1)], { default: 'one@x.io', 'acc-2': 'two@x.io' }),
    hostLogins('b', [reading('acc-7', 10, 1)], { 'acc-7': 'two@x.io' }, 'acc-7'),
  ]
  const onA = loginRows(hosts, 'a')
  const one = onA.find((row) => row.email === 'one@x.io')!
  const two = onA.find((row) => row.email === 'two@x.io')!
  expect(one).toMatchObject({ inUse: true, namedBy: { hostId: 'a', accountId: 'default' } })
  expect(two).toMatchObject({
    inUse: false,
    namedBy: { hostId: 'a', accountId: 'acc-2' },
    where: [
      { hostId: 'a', inUse: false },
      { hostId: 'b', inUse: true },
    ],
  })
  // Opened for no host in particular, a login is in use when any host's threads use it.
  expect(loginRows(hosts).find((row) => row.email === 'two@x.io')!.inUse).toBe(true)
})

it('lists the login in use first, then the ones another host uses, then the most room, and those at a limit last', () => {
  const hosts = [
    hostLogins(
      'a',
      [reading('full', 100, 1), reading('roomy', 5, 1), reading('used', 70, 1), reading(undefined, 95, 1)],
      { full: 'f@x.io', roomy: 'r@x.io', used: 'u@x.io', default: 'd@x.io' },
    ),
    hostLogins('b', [reading('u2', 70, 2)], { u2: 'u@x.io' }, 'u2'),
  ]
  const rows = providerLoginRows(loginRows(hosts, 'a'), 'claude-code')
  expect(rows.map((row) => row.email)).toEqual(['d@x.io', 'u@x.io', 'r@x.io', 'f@x.io'])
  expect(loginsWithRoom(rows)).toBe(3)
})

it('matches one login across hosts by the provider account id, and by email for a host that knows only that', () => {
  const logins = loginsAcrossHosts([
    {
      hostId: 'a',
      host: 'Mac',
      readings: [reading(undefined, 40, 1)],
      emails: { 'claude-code': { default: 'me@x.io' } },
      accountKeys: { 'claude-code': { default: 'uuid-1' } },
    },
    {
      hostId: 'b',
      host: 'vps',
      readings: [reading('acc-9', 55, 2)],
      emails: {},
      accountKeys: { 'claude-code': { 'acc-9': 'uuid-1' } },
    },
    {
      hostId: 'c',
      host: 'old',
      readings: [reading(undefined, 50, 3)],
      emails: { 'claude-code': { default: 'ME@x.io' } },
    },
  ])
  expect(logins).toHaveLength(1)
  expect(logins[0]).toMatchObject({ accountKey: 'uuid-1', email: 'me@x.io', hosts: ['Mac', 'vps', 'old'] })
})

it('keeps two people apart when their account ids differ, even with the same limits', () => {
  const logins = loginsAcrossHosts([
    {
      hostId: 'a',
      host: 'Mac',
      readings: [reading(undefined, 40, 1)],
      emails: {},
      accountKeys: { 'claude-code': { default: 'u1' } },
    },
    {
      hostId: 'b',
      host: 'vps',
      readings: [reading(undefined, 40, 1)],
      emails: {},
      accountKeys: { 'claude-code': { default: 'u2' } },
    },
  ])
  expect(logins).toHaveLength(2)
})

it('lists every host of a login while there are few, and otherwise the current host first with the rest counted', () => {
  const place = (hostId: string, inUse = false) => ({ hostId, host: hostId, inUse })
  expect(hostLine([place('a'), place('b', true)], 'a')).toEqual({ shown: [place('a'), place('b', true)], hidden: [] })
  const many = [place('a'), place('b', true), place('c'), place('d', true)]
  expect(hostLine(many, 'c')).toEqual({ shown: [place('c')], hidden: [place('b', true), place('d', true), place('a')] })
  // Without a current host, a host that uses the login leads.
  expect(hostLine(many).shown).toEqual([place('b', true)])
})

it('lists every plan with the chosen one first and marked, its provider leading', () => {
  const row = (accountId: string, inUse = false) => ({
    inUse,
    email: accountId === 'work' ? 'Me@Work.com' : null,
    places: [{ hostId: 'a', accountId }],
  })
  const sections = [
    { provider: 'claude-code' as const, rows: [row('main', true), row('work')] },
    { provider: 'codex' as const, rows: [row('default', true)] },
  ]
  const read = (chosen: Parameters<typeof chosenFirst>[1]) =>
    chosenFirst(sections, chosen).map((section) => [
      section.provider,
      section.chosen,
      section.rows.map((entry) => `${entry.places[0]!.accountId}${entry.chosen ? '*' : ''}`),
    ])
  // A chosen login leads its provider, and its provider leads the list; nothing is left out.
  expect(read({ provider: 'codex' })).toEqual([
    ['codex', true, ['default*']],
    ['claude-code', false, ['main', 'work']],
  ])
  expect(read({ provider: 'claude-code', accountId: 'work' })).toEqual([
    ['claude-code', true, ['work*', 'main']],
    ['codex', false, ['default']],
  ])
  // Usage names a login across hosts by its email.
  expect(read({ provider: 'claude-code', accountId: '@me@work.com' })[0]![2]).toEqual(['work*', 'main'])
  // Without an account, the provider's login in use stands for it; the provider as a whole marks no login.
  expect(read({ provider: 'claude-code' })[0]).toEqual(['claude-code', true, ['main*', 'work']])
  expect(read({ provider: 'claude-code', accountId: null })[0]).toEqual(['claude-code', true, ['main', 'work']])
  // Nothing chosen, or a plan no longer listed: every plan in its own order, none marked.
  expect(read(null)).toEqual([
    ['claude-code', false, ['main', 'work']],
    ['codex', false, ['default']],
  ])
  expect(read({ provider: 'cursor' })).toEqual(read(null))
})

const first = (readings: UsageReading[]) => peakOf({ readings })
const login = (
  standing: 'ok' | 'near' | 'reached' | null,
  hostIds = ['a'],
  provider: 'claude-code' | 'codex' = 'claude-code',
) => ({
  provider,
  standing,
  hostIds,
})

it('calls a login reached only at its limit, near before that, and nothing once the window has reset', () => {
  const at = (usedPercent: number, extra: Partial<UsageReading> = {}) =>
    limitStanding([{ ...reading(undefined, usedPercent, 1), ...extra }], first, 1000)
  expect([at(69), at(70), at(95), at(100)]).toEqual(['ok', 'near', 'near', 'reached'])
  expect(at(10, { status: 'limited' })).toBe('reached')
  expect(at(100, { status: 'limited', resetsAt: 1001 })).toBe('reached')
  expect(at(100, { status: 'limited', resetsAt: 1000 })).toBeNull()
  expect(limitStanding([], first, 1000)).toBeNull()
})

it('warns in the warn tone while logins are close and the bad tone once one is at its limit', () => {
  expect(usageWarning([login('ok'), login(null)])).toBeNull()
  expect(usageWarning([login('near'), login('near'), login('ok')])).toMatchObject({ tone: 'warn', reached: 0, near: 2 })
  expect(usageWarning([login('near'), login('reached')])).toMatchObject({ tone: 'bad', reached: 1, near: 1 })
})

it('says a provider has room only for another login of it on the same host whose usage is known', () => {
  const room = (...logins: ReturnType<typeof login>[]) => usageWarning([login('reached'), ...logins])?.withRoom
  expect(room(login('ok'))).toEqual(['claude-code'])
  expect(room(login('near'), login('reached'))).toEqual(['claude-code'])
  expect(room()).toEqual([])
  expect(room(login('reached'), login(null))).toEqual([])
  expect(room(login('ok', ['b']))).toEqual([])
  expect(room(login('ok', ['a'], 'codex'))).toEqual([])
  expect(usageWarning([login('near'), login('ok')])?.withRoom).toEqual([])
})

it('lists providers with a login at its limit first, then with a close one, leaving each list in order', () => {
  const sections = [
    { provider: 'claude-code', rows: ['ok-1', 'near-1', 'ok-2'] },
    { provider: 'codex', rows: ['ok-3', 'near-2', 'reached-1'] },
    { provider: 'cursor', rows: ['unknown'] },
  ]
  const ordered = limitsFirst(sections, (row: string) => {
    const kind = row.split('-')[0]
    return kind === 'reached' || kind === 'near' || kind === 'ok' ? kind : null
  })
  expect(ordered.map((section) => section.rows)).toEqual([
    ['ok-3', 'near-2', 'reached-1'],
    ['ok-1', 'near-1', 'ok-2'],
    ['unknown'],
  ])
})
