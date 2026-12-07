import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describeOutward } from '@ramu/shared/outwardActions'
import type { AgentEvent, AgentSessionState } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { REQUEST_KINDS } from '../src/agent/sessionStore'
import { PermissionApprovals } from '../src/agent/permissionApprovals'
import { UserRequests, type UserRequestsHost } from '../src/agent/userRequests'

let db: Db
let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-outward-'))
  db = openDb(join(dir, 'state.sqlite'))
  db.exec('PRAGMA foreign_keys = OFF')
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

function setup(said: string[]) {
  for (const text of said)
    db.prepare(
      'INSERT INTO agent_events (session_id, seq, event) VALUES (?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM agent_events WHERE session_id = ?), ?)',
    ).run('session', 'session', JSON.stringify({ kind: 'user', text }))
  let state: AgentSessionState = 'running'
  const events: AgentEvent[] = []
  const host = {
    get: () => ({ state, provider: 'claude-code', cwd: '/work/app', settings: { access: 'edits' } }),
    requestEvents: () => events.filter((event) => REQUEST_KINDS.includes(event.kind)),
    record: (_id: string, event: AgentEvent) => events.push(event),
    setState: (_id: string, next: AgentSessionState) => {
      state = next
    },
    shutdown: () => false,
    live: new Map(),
    runners: new Map(),
  } as unknown as UserRequestsHost
  const requests = new UserRequests(host, db)
  const card = () =>
    events.findLast((e) => e.kind === 'permission-request') as Extract<AgentEvent, { kind: 'permission-request' }>
  return { requests, events, card, state: () => state }
}

const mail = (to: string, body = 'Report attached') =>
  describeOutward('send_email', { to, subject: 'Report', body }, { server: 'Gmail', action: 'write' })!

it('shows every recipient and the exact content, and flags a recipient the person never named', async () => {
  const s = setup(['Send the report to ana@example.com'])
  const waiting = s.requests.requestPermission('session', 'Gmail: send_email', 'Arguments: {}', undefined, {
    outward: mail('ana@example.com, stranger@evil.test'),
  })
  expect(s.card().outward).toMatchObject({
    destination: 'Gmail',
    recipients: ['ana@example.com', 'stranger@evil.test'],
    content: 'Report attached',
    flags: [{ code: 'recipient-not-mentioned', values: ['stranger@evil.test'] }],
  })
  s.requests.replyPermission('session', s.card().requestId, true)
  expect(await waiting).toBe(true)
})

it('remembers an exact destination for later sends, visibly and revocably, and only that destination', async () => {
  const s = setup(['Email ana@example.com'])
  const first = s.requests.requestPermission('session', 'Gmail: send_email', '', undefined, {
    outward: mail('ana@example.com'),
  })
  const requestId = s.card().requestId
  s.requests.replyPermission('session', requestId, true, undefined, 'destination')
  expect(await first).toBe(true)
  expect(s.events.at(-1)).toMatchObject({ kind: 'request-resolved', outcome: 'allowed-destination' })
  const saved = new PermissionApprovals(db).listSaved()
  expect(saved).toMatchObject([{ destination: true, label: 'message · Gmail · ana@example.com' }])

  // The same destination goes without a card the person must answer; the card is recorded as allowed.
  expect(
    await s.requests.requestPermission('session', 'Gmail: send_email', '', undefined, {
      outward: mail('ana@example.com'),
    }),
  ).toBe(true)
  expect(s.events.at(-1)).toMatchObject({ outcome: 'allowed-destination' })

  // Another recipient asks again.
  void s.requests.requestPermission('session', 'Gmail: send_email', '', undefined, {
    outward: mail('ana@example.com, bob@example.com'),
  })
  expect(s.events.at(-1)).toMatchObject({ kind: 'permission-request' })
  s.requests.replyPermission('session', s.card().requestId, false)

  // Forgetting from the card removes the saved rule, so the next send asks.
  s.requests.forgetPermission('session', requestId, 'destination')
  expect(new PermissionApprovals(db).listSaved()).toEqual([])
  void s.requests.requestPermission('session', 'Gmail: send_email', '', undefined, { outward: mail('ana@example.com') })
  expect(s.events.at(-1)).toMatchObject({ kind: 'permission-request' })
})

it('never remembers or switches on Always allow for sensitive data, and keeps the value out of the record', async () => {
  const s = setup(['Send ana@example.com the card details'])
  const always = vi.fn()
  new PermissionApprovals(db).rememberDestination(
    'claude-code',
    mail('ana@example.com').destinationKey,
    'message · Gmail · ana@example.com',
  )
  const waiting = s.requests.requestPermission('session', 'Gmail: send_email', '', undefined, {
    always,
    outward: mail('ana@example.com', 'Card 4111 1111 1111 1111'),
  })
  const card = s.card()
  // A remembered destination does not let sensitive data through.
  expect(card.outward?.sensitive).toEqual([{ kind: 'card', count: 1 }])
  expect(card).not.toHaveProperty('approvalAlways')
  expect(JSON.stringify(s.events)).not.toContain('4111 1111 1111 1111')
  expect(() => s.requests.replyPermission('session', card.requestId, true, undefined, 'destination')).toThrow(
    'only be approved once',
  )
  expect(() => s.requests.replyPermission('session', card.requestId, true, undefined, 'user')).toThrow(
    'only be approved once',
  )
  s.requests.replyPermission('session', card.requestId, true)
  expect(await waiting).toBe(true)
  expect(always).not.toHaveBeenCalled()
})

it('tells a caller the card is up and keeps the thread working, for an agent that goes on while it waits', async () => {
  const s = setup([])
  const shown = vi.fn()
  const waiting = s.requests.requestPermission('session', 'Gmail: send_email', '', undefined, {
    outward: mail('ana@example.com'),
    onShown: shown,
  })
  expect(shown).toHaveBeenCalledWith(s.card().requestId)
  expect(s.state()).toBe('running')
  s.requests.replyPermission('session', s.card().requestId, false)
  expect(await waiting).toBe(false)
})
