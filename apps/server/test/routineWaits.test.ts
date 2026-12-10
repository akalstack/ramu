import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { RoutineService, type ConnectorItem } from '../src/background/routines'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type RoutineInput, type RoutineRule } from '@ramu/shared/types'
import type { WebhookRequest, WebhookTrigger } from '@ramu/shared/webhooks'
import type { AgentService } from '../src/agent'

const DAY = 24 * 60 * 60_000
let db: Db, dir: string, ws: Workspace, service: RoutineService
let start: ReturnType<typeof vi.fn>, submit: ReturnType<typeof vi.fn>, ended: ReturnType<typeof vi.fn>
let thread: string

beforeEach(async () => {
  db = openDb(':memory:')
  dir = mkdtempSync(join(tmpdir(), 'ramu-routine-waits-'))
  ws = new Workspace(db, join(dir, 'worktrees'))
  start = vi.fn(() => ({ id: 'session' }))
  submit = vi.fn(async () => {})
  const agents = {
    validateSettings: async () => {},
    startReviewed: start,
    isRecoveryPending: () => false,
    providerWait: () => null,
    autoResumeOf: () => true,
    getGoal: () => null,
    queued: () => [],
    get: () => ({ id: 'session', state: 'running' }),
    list: () => [
      { id: 'thread-session', parentId: null, state: 'idle', createdAt: 0, settings: DEFAULT_AGENT_SETTINGS },
    ],
    context: () => null,
    submit,
  } as unknown as AgentService
  service = new RoutineService(db, ws, agents, () => {})
  ended = vi.fn()
  service.waitEnded = ended as unknown as RoutineService['waitEnded']
  thread = (await ws.createTask({ projectId: NO_PROJECT, title: 'Release', mode: 'current' })).id
})
afterEach(async () => {
  await service.stop()
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

/** A GitHub webhook that matches only pull request 42 being merged. */
const merged: WebhookTrigger = {
  kind: 'webhook',
  source: 'github',
  filters: [
    { path: 'body.action', op: 'equals', value: 'closed' },
    { path: 'body.pull_request.merged', op: 'equals', value: 'true' },
    { path: 'body.pull_request.number', op: 'equals', value: '42' },
  ],
  signature: null,
  replayKey: null,
  coalesceKey: null,
  coalesceSeconds: 120,
  fields: ['body.pull_request.number'],
}
const closed = (number: number, wasMerged = true): WebhookRequest => ({
  headers: { 'x-github-event': 'pull_request' },
  body: { action: 'closed', pull_request: { number, merged: wasMerged, title: `PR ${number}` } },
})
const wait = (rule: RoutineRule = merged, extra: Partial<RoutineInput> = {}): RoutineInput => ({
  name: 'PR #42 merges',
  prompt: '',
  projectId: NO_PROJECT,
  timezone: 'Asia/Jakarta',
  rule,
  missedPolicy: 'latest',
  settings: DEFAULT_AGENT_SETTINGS,
  targetTaskId: thread,
  once: true,
  ...extra,
})
const mail = (key: string, from: string): ConnectorItem => ({
  key,
  summary: `Mail from ${from}`,
  fields: { from, subject: 'Re: the plan' },
})

describe('a one-shot wait', () => {
  it('runs on the first matching event in the thread that asked, then deletes itself', async () => {
    const now = Date.now()
    const s = service.save(wait(merged, { by: 'in 3 days', message: 'The PR merged' }), undefined, now)
    expect(s).toMatchObject({ once: true, state: 'active' })
    expect(service.said(s, now).timing).toMatch(/^Waiting once · until /)

    expect(service.deliver(s, closed(42), { signed: true, now }).outcome).toBe('started')
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1))
    const [sessionId, prompt, , , , , card] = submit.mock.calls[0]!
    expect(sessionId).toBe('thread-session')
    expect(prompt).toContain('The wait "PR #42 merges" is over: it happened.')
    expect(prompt).toContain('"The PR merged"')
    expect(card).toMatchObject({ kind: 'ramu', title: 'It happened: {0}', values: { 0: 'PR #42 merges' } })
    expect(start).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(service.find(s.id)).toBeNull())
    // The thread already has its message, so nothing is added to Needs you.
    expect(ended).not.toHaveBeenCalled()
  })

  it('takes only the event its filter names', async () => {
    const now = Date.now()
    const s = service.save(wait(), undefined, now)
    expect(service.deliver(s, closed(41), { signed: true, now }).outcome).toBe('filtered')
    expect(service.deliver(s, closed(42, false), { signed: true, now }).outcome).toBe('filtered')
    await service.tick(now)
    expect(submit).not.toHaveBeenCalled()
    expect(service.get(s.id).state).toBe('active')
  })

  it('runs once when several events arrive in one look', async () => {
    const now = Date.now()
    const s = service.save(
      wait({ kind: 'connector', event: 'mail-received', match: 'Ana' }, { name: 'Ana replies' }),
      undefined,
      now,
    )
    service.connectorItems(s.id, { items: [] }, now)
    const outcomes = service
      .connectorItems(s.id, { items: [mail('m1', 'Ana'), mail('m2', 'Ana')] }, now)
      .map((delivery) => delivery.outcome)
    expect(outcomes).toEqual(['started', 'paused'])
    await vi.waitFor(() => expect(service.find(s.id)).toBeNull())
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it('runs at its deadline when the event never came, and shows in Needs you', async () => {
    const now = Date.now()
    const s = service.save(
      wait({ kind: 'connector', event: 'mail-received', match: 'Ana' }, { name: 'Ana replies', by: 'in 2 days' }),
      undefined,
      now,
    )
    expect(s.nextRunAt).toBe(now + 2 * DAY)
    await service.tick(now + DAY)
    expect(submit).not.toHaveBeenCalled()

    await service.tick(now + 2 * DAY)
    expect(submit).toHaveBeenCalledTimes(1)
    const [, prompt, , , , , card] = submit.mock.calls[0]!
    expect(prompt).toMatch(/is over: \w{3} \d{1,2} \w{3} came and it has not happened/)
    expect(card).toMatchObject({ title: 'Not by {1}: {0}', values: { 0: 'Ana replies', 1: expect.any(String) } })
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ id: s.id }), { day: expect.any(String) })
    expect(service.find(s.id)).toBeNull()
  })

  it('without a thread to tell, puts what happened in Needs you and starts no thread', async () => {
    const now = Date.now()
    const s = service.save(wait(merged, { targetTaskId: null, message: 'PR #42 merged' }), undefined, now)
    service.deliver(s, closed(42), { signed: true, now })
    await vi.waitFor(() => expect(service.find(s.id)).toBeNull())
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ id: s.id }), { day: null })
    expect(start).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })

  it('waits seven days by default and keeps its deadline across an edit', () => {
    const now = Date.now()
    const s = service.save(wait(), undefined, now)
    expect(s.nextRunAt).toBe(now + 7 * DAY)
    expect(s.by).toMatch(/[+-]\d\d:\d\d$/)
    const edited = service.save({ ...s, name: 'PR #42 lands' }, s.id, now + DAY)
    expect(edited.nextRunAt).toBe(now + 7 * DAY)
  })

  it('refuses deadlines out of range and rules that are not events', () => {
    const now = Date.now()
    expect(() => service.save(wait(merged, { by: 'in 91 days' }), undefined, now)).toThrow('90 days')
    expect(() => service.save(wait(merged, { by: new Date(now - 60_000).toISOString() }), undefined, now)).toThrow(
      'future',
    )
    expect(() => service.save(wait(merged, { by: 'next Friday' }), undefined, now)).toThrow('ISO time')
    expect(() => service.save(wait({ kind: 'daily', time: '09:00' }), undefined, now)).toThrow('starts on an event')
    expect(() =>
      service.save(wait(merged, { prompt: 'Check', steps: [{ kind: 'ask', prompt: 'More' }] }), undefined, now),
    ).toThrow('without steps')
    expect(() => service.save(wait(merged, { once: false, by: 'in 2 days', prompt: 'Check' }), undefined, now)).toThrow(
      'set once',
    )
    expect(() => service.save(wait(merged, { targetTaskId: null }), undefined, now)).toThrow('prompt')
  })

  it('cannot be run by hand', () => {
    const s = service.save(wait(), undefined, Date.now())
    expect(() => service.runNow(s.id)).toThrow('event or at its deadline')
  })
})
