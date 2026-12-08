import { REQUEST_KINDS } from '../src/agent/sessionStore'
import { expect, it, vi } from 'vitest'
import { UserRequests, type UserRequestsHost } from '../src/agent/userRequests'
import type { Db } from '../src/db'
import type { AgentEvent, AgentSessionState } from '@ramu/shared/types'

function setup(runner?: { replyPermission: (id: string, allow: boolean) => void }) {
  let state: AgentSessionState = 'needs-input'
  const events: AgentEvent[] = [
    {
      kind: 'permission-request',
      requestId: 'stale',
      toolName: 'Read',
      title: 'Allow Read?',
      detail: '/private/tmp/images/5.png',
    },
  ]
  const host = {
    get: () => ({ state, taskId: 'task', provider: 'claude-code', settings: { access: 'full' } }),
    requestEvents: () => events.filter((event) => REQUEST_KINDS.includes(event.kind)),
    record: (_id: string, event: AgentEvent) => events.push(event),
    setState: (_id: string, next: AgentSessionState) => {
      state = next
    },
    shutdown: () => false,
    live: new Map([['session', { pending: new Map() }]]),
    runners: new Map(runner ? [['session', runner]] : []),
  } as unknown as UserRequestsHost
  const db = { prepare: () => ({ get: () => undefined, all: () => [], run: () => {} }) } as unknown as Db
  return { requests: new UserRequests(host, db), events, state: () => state }
}

it('closes a Claude card the agent stopped waiting for as expired, without an error', () => {
  const s = setup()
  expect(() => s.requests.replyPermission('session', 'stale', true)).not.toThrow()
  expect(s.events.at(-1)).toEqual({ kind: 'request-resolved', requestId: 'stale', outcome: 'expired' })
  expect(s.state()).toBe('running')
  // A second click on the closed card is refused by the host; the card reads that as already closed.
  expect(() => s.requests.replyPermission('session', 'stale', false)).toThrow('already closed')
})

it('closes a provider card as expired when its runner no longer has the request', () => {
  const replyPermission = vi.fn(() => {
    throw new Error('That request is no longer pending')
  })
  const s = setup({ replyPermission })
  expect(() => s.requests.replyPermission('session', 'stale', false)).not.toThrow()
  expect(replyPermission).toHaveBeenCalledOnce()
  expect(s.events.at(-1)).toEqual({ kind: 'request-resolved', requestId: 'stale', outcome: 'expired' })
})
