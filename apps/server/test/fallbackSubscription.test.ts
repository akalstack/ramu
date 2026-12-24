import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APP_PREFERENCES,
  type AgentProvider,
  type AppPreferences,
  type ProviderCatalog,
  type UsageReading,
} from '@ramu/shared/types'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import { AgentService } from '../src/agent'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import { UsageService } from '../src/providers/usage'
import { openDb, type Db } from '../src/db'
import { configureProviderBinaries } from '../src/providers/providerBinaries'

// Two subscriptions on each of two providers, `default` first in the order; neither login runs on an API key.
const catalogs: ProviderCatalog[] = AGENT_PROVIDERS.map((provider) => ({
  provider,
  models: [{ provider, id: 'main', name: 'Main', isDefault: true, efforts: ['high'], defaultEffort: 'high' }],
}))
const prefs: AppPreferences = {
  ...DEFAULT_APP_PREFERENCES,
  fallback: {
    ...DEFAULT_APP_PREFERENCES.fallback,
    order: (['antigravity', 'cursor'] as const).map((provider) => ({
      id: provider,
      provider,
      model: 'main',
      effort: null,
    })),
  },
  providerBinaries: Object.fromEntries(
    (['antigravity', 'cursor'] as const).map((provider) => [
      provider,
      { binary: '', accountId: 'default', accounts: [{ id: 'b', name: 'Second' }] },
    ]),
  ),
}
const full = (provider: AgentProvider, accountId: string): UsageReading => ({
  provider,
  ...(accountId !== 'default' ? { accountId } : {}),
  window: 'five_hour',
  usedPercent: 100,
  status: 'limited',
  source: 'notice',
  updatedAt: Date.now(),
  resetsAt: Date.now() + 3600000,
})

const room = (provider: AgentProvider, accountId: string): UsageReading => ({
  ...full(provider, accountId),
  usedPercent: 3,
  status: 'ok',
  updatedAt: Date.now() + 1000,
})

let db: Db
let cwd: string
let service: AgentService | undefined
beforeEach(() => {
  db = openDb(':memory:')
  cwd = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-fallback-subscription-')))
  preferences = prefs
  configureProviderBinaries(prefs.providerBinaries)
  usage = new UsageService(
    () => [],
    () => {},
    () => {},
  )
  service = host()
  db.exec(`INSERT INTO projects (id,name,created_at) VALUES ('p','P',0);
    INSERT INTO tasks (id,project_id,title,mode,status,created_at) VALUES ('t','p','T','current','idle',0);`)
})
afterEach(() => {
  service?.stopAll()
  service = undefined
  db.close()
  rmSync(cwd, { recursive: true, force: true })
  configureProviderBinaries({})
})

const factory: AgentRunnerFactory = (_scope, _settings, emit) => {
  const run = async () => {
    emit({ kind: 'text', text: 'Done' })
    emit({ kind: 'result', text: 'Done', isError: false, costUsd: null })
  }
  return {
    start: run,
    send: run,
    steer: run,
    interrupt: async () => {},
    stop: async () => {},
    replyPermission() {},
    replyQuestion() {},
  }
}

let usage: UsageService
let preferences: AppPreferences

/** A service over the test's database, as the host builds it at every start. */
function host() {
  const next = new AgentService(
    db,
    () => {},
    () => {
      throw new Error('Unexpected Claude query')
    },
    { antigravity: factory, cursor: factory },
  )
  vi.spyOn(next, 'catalog').mockResolvedValue(catalogs)
  next.preferences = () => preferences
  next.usage = usage
  next.refreshAccountUsage = vi.fn(async () => {})
  return next
}

async function idle(id: string) {
  for (let i = 0; i < 200; i++) {
    if (service!.get(id).state === 'idle') return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('Thread did not finish')
}

async function start(taskId: string, provider: AgentProvider, accountId: string) {
  const s = await service!.startReviewed(taskId, { cwd, additionalDirs: [], covers: [cwd] }, 'Start', {
    ...DEFAULT_AGENT_SETTINGS,
    provider,
    model: 'main',
    accountId,
    autoFallback: true,
  })
  await idle(s.id)
  return s.id
}

const on = (id: string) => {
  const { provider, accountId } = service!.get(id).settings
  return `${provider}:${accountId ?? 'default'}`
}

/** Sends the next message with these logins at their limit, and says where the thread ran it. */
async function send(id: string, ...limited: [AgentProvider, string][]) {
  usage.update([
    ...(['antigravity', 'cursor'] as const).flatMap((provider) =>
      ['default', 'b'].map((accountId) =>
        limited.some(([p, a]) => p === provider && a === accountId)
          ? full(provider, accountId)
          : room(provider, accountId),
      ),
    ),
  ])
  await service!.send(id, 'Next')
  await idle(id)
  return on(id)
}

/** A thread that began on antigravity:b and was moved to cursor:default by a limit. */
async function movedThread() {
  const id = await start('t', 'antigravity', 'b')
  // It really starts on the second login, or the rest would prove nothing.
  expect(on(id)).toBe('antigravity:b')
  expect(await send(id, ['antigravity', 'b'])).toBe('cursor:default')
  return id
}

const limitBoth: [AgentProvider, string][] = [
  ['antigravity', 'b'],
  ['cursor', 'default'],
]

it('comes back from another provider only to the login the thread used there', async () => {
  const id = await movedThread()
  // `antigravity:default` has room, but it is a second subscription nobody chose.
  expect(await send(id, ...limitBoth)).toBe('cursor:default')
  // Its own login has room again: it goes back there.
  expect(await send(id, ['cursor', 'default'])).toBe('antigravity:b')
})

it('takes a login billed per use when its own is still at its limit', async () => {
  const id = await movedThread()
  service!.apiKeyLogins = () => new Set(['antigravity:default'])
  expect(await send(id, ...limitBoth)).toBe('antigravity:default')
})

it('remembers the login across a restart, and reads it from the transcript of an older thread', async () => {
  for (const older of [false, true]) {
    const taskId = older ? 'old' : 't'
    if (older)
      db.exec(
        `INSERT INTO tasks (id,project_id,title,mode,status,created_at) VALUES ('old','p','T','current','idle',0)`,
      )
    const id = await start(taskId, 'antigravity', 'b')
    await send(id, ['antigravity', 'b'])
    if (older) db.prepare("DELETE FROM app_state WHERE key LIKE 'thread-logins:%'").run()
    service!.stopAll()
    service = host()
    expect(await send(id, ...limitBoth)).toBe('cursor:default')
  }
})

it('keeps the login when a rewind removes the messages that showed it', async () => {
  const id = await movedThread()
  db.prepare("DELETE FROM app_state WHERE key LIKE 'thread-logins:%'").run()
  const last = db
    .prepare("SELECT MIN(seq) AS seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'user'")
    .get(id) as { seq: number }
  await service!.rewind(id, last.seq)
  expect(await send(id, ...limitBoth)).toBe('cursor:default')
})

it('returns to a login the person picked since', async () => {
  const id = await movedThread()
  await service!.configure(id, {
    ...service!.get(id).settings,
    provider: 'antigravity',
    accountId: 'default',
    autoFallback: true,
  })
  await service!.configure(id, { ...service!.get(id).settings, provider: 'cursor', autoFallback: true })
  await service!.configure(id, { ...service!.get(id).settings, autoFallback: true })
  expect(await send(id, ['cursor', 'default'])).toBe('antigravity:default')
})

it('takes no other subscription when the login it used was turned off', async () => {
  const id = await movedThread()
  preferences = {
    ...prefs,
    providerBinaries: {
      ...prefs.providerBinaries,
      antigravity: { binary: '', accountId: 'default', accounts: [{ id: 'b', name: 'Second', enabled: false }] },
    },
  }
  configureProviderBinaries(preferences.providerBinaries)
  expect(await send(id, ['cursor', 'default'])).toBe('cursor:default')
})

it('holds a thread an agent started to the login its starter uses', async () => {
  const starter = await movedThread()
  db.exec(`INSERT INTO tasks (id,project_id,title,mode,status,created_at) VALUES ('c','p','Child','current','idle',0)`)
  db.prepare(
    "INSERT INTO thread_links (id,group_id,source_task_id,source_session_id,target_task_id,depth,created_at) VALUES ('l','g','t',?,'c',1,0)",
  ).run(starter)
  const child = await start('c', 'cursor', 'default')
  // The starter used antigravity:b, so the thread it started reaches no other antigravity subscription.
  expect(await send(child, ['cursor', 'default'])).toBe('antigravity:b')
  expect(await send(child, ...limitBoth)).not.toBe('antigravity:default')
})

it('remembers the login a thread was asked to start on when a limit moved it before it began', async () => {
  usage.update([full('antigravity', 'b')])
  const id = await start('t', 'antigravity', 'b')
  expect(on(id)).toBe('cursor:default')
  expect(await send(id, ...limitBoth)).toBe('cursor:default')
})
