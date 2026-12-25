import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RESUME_ON_CHOICE, WAIT_ON_CHOICE } from '@ramu/shared/chat/settingsChanges'
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APP_PREFERENCES,
  type AgentEvent,
  type AgentProvider,
  type AgentSettings,
  type AppPreferences,
  type ProviderCatalog,
  type UsageReading,
} from '@ramu/shared/types'
import { AdmissionQueue } from '../src/background/admission'
import { AgentService, type QueryFn } from '../src/agent'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import { LIMIT_CONTINUATION, earlyTryBackoff } from '../src/agent/providerWait'
import { ProviderLimitError } from '../src/agent/usageLimit'
import { openDb, type Db } from '../src/db'
import { MobilePush } from '../src/remote/mobilePush'
import { testRoom } from './testRoom'

/** Runs the real service against a scripted runner, so limit handling is exercised end to end without a provider. */
interface Script {
  /** Every start emits a confident limit while this is true. */
  limit: boolean
  /** A low-confidence limit signal for this many starts, then success. */
  low: number
  /** A runtime error thrown by `start` (as a rejected promise) while set. */
  throws: string | null
  /** A turn that never ends, as one cut off by a restart. */
  hang: boolean
  /** Only this provider is at its limit. */
  limitOn?: AgentProvider
}
interface Started {
  provider: AgentProvider
  prompt: string
  resume: string | null
  at: number
}

let db: Db
let tmp: string
let cwd: string
let starts: Started[]
let script: Script
let services: AgentService[]

const catalog: ProviderCatalog[] = [
  {
    provider: 'claude-code',
    models: [
      {
        provider: 'claude-code',
        id: 'sonnet',
        name: 'Sonnet',
        efforts: ['low'],
        defaultEffort: 'low',
        isDefault: true,
      },
    ],
  },
  {
    provider: 'codex',
    models: [
      { provider: 'codex', id: 'codex-test', name: 'Codex', efforts: ['low'], defaultEffort: 'low', isDefault: true },
    ],
  },
]
const scopeOf = (dir: string) => ({ cwd: dir, additionalDirs: [], covers: [dir] })
const until = async (cond: () => boolean, ms = 6000) => {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const factory: AgentRunnerFactory = (_scope, settings, emit) => {
  let n = 0
  const run = async (prompt: string, resume: string | null) => {
    starts.push({ provider: settings.provider, prompt, resume, at: Date.now() })
    if (script.throws) throw new Error(script.throws)
    emit({ kind: 'init', providerSessionId: `native-${starts.length}`, model: 'fake', cwd })
    emit({ kind: 'state', state: 'running' })
    if (script.limit || script.limitOn === settings.provider) {
      emit({ kind: 'result', text: "You've hit your usage limit.", isError: true, costUsd: null }, true)
      return
    }
    if (script.hang) return
    if (script.low > 0) {
      script.low--
      emit({ kind: 'result', text: 'Rate limit exceeded?', isError: true, costUsd: null }, 'low')
      return
    }
    emit({ kind: 'text', text: `answer ${++n}`, messageId: `m${starts.length}` })
    emit({ kind: 'result', text: 'done', isError: false, costUsd: null })
  }
  return {
    start: (prompt, resume) => run(prompt, resume),
    send: (prompt) => run(prompt, null),
    steer: async () => {},
    interrupt: async () => {},
    stop: async () => {},
    replyPermission: () => {},
    replyQuestion: () => {},
  }
}

const noClaude: QueryFn = () => {
  throw new Error('Claude SDK is not used in these tests')
}
const make = (prefs: Partial<AppPreferences['fallback']> = {}) => {
  const svc = new AgentService(db, () => {}, noClaude, factory)
  vi.spyOn(svc, 'catalog').mockResolvedValue(catalog)
  svc.preferences = () => ({
    ...DEFAULT_APP_PREFERENCES,
    fallback: { ...DEFAULT_APP_PREFERENCES.fallback, ...prefs },
  })
  services.push(svc)
  return svc
}
// Claude Code keeps the SDK loop, so the scripted runner stands in for Codex.
const stay: AgentSettings = { ...DEFAULT_AGENT_SETTINGS, provider: 'codex', access: 'full', autoFallback: false }

const waitOf = (svc: AgentService, id: string) => svc.providerWait(id)
const record = (svc: AgentService, id: string, event: AgentEvent) =>
  (svc as unknown as { record: (id: string, event: AgentEvent) => void }).record(id, event)
/** Moves the recorded reset into the past, as if the limit had lifted. */
const expire = (svc: AgentService, id: string) => {
  const wait = waitOf(svc, id)!
  record(svc, id, { ...wait, retryAt: Date.now() - 1, updatedAt: Date.now(), at: undefined } as AgentEvent)
}
const groups = (svc: AgentService) =>
  (svc as unknown as { parts: { providerWaits: { groups: Map<string, unknown> } } }).parts.providerWaits.groups
const timers = (svc: AgentService) =>
  (svc as unknown as { parts: { providerWaits: { noticeTimers: Map<string, unknown> } } }).parts.providerWaits
    .noticeTimers
const failed = (svc: AgentService, id: string) =>
  svc.get(id).state === 'failed' || svc.events(id).some((e) => e.kind === 'state' && e.state === 'failed')

beforeEach(() => {
  db = openDb(':memory:')
  starts = []
  script = { limit: false, low: 0, throws: null, hang: false }
  services = []
  tmp = mkdtempSync(join(tmpdir(), 'ramu-wait-'))
  cwd = realpathSync(tmp)
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('p', 'P', 0); INSERT INTO repositories VALUES ('r', 'p', 'repo', '${cwd}');
           INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('t', 'p', 'T', 'current', 'idle', 0),
           ('t2', 'p', 'T2', 'current', 'idle', 0);`)
})
afterEach(() => {
  for (const svc of services) svc.stopAll()
  rmSync(tmp, { recursive: true, force: true })
})

describe('boot path', () => {
  it('index.ts re-arms waits through the single recoverOnBoot call', () => {
    const source = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')
    // Removing the call, or going back to loose calls that can be dropped one by one, must fail this.
    expect(source).toMatch(/await agents\.recoverOnBoot\(\)/)
    expect(source).not.toMatch(/agents\.goalsSettingsChanged\(\)/)
  })

  it('recoverOnBoot restores helpers, resumes interrupted chats, then re-arms goal and limit timers, in that order', async () => {
    const svc = make()
    const order: string[] = []
    vi.spyOn(svc, 'restoreHelperTranscripts').mockImplementation(async () => void order.push('helpers'))
    vi.spyOn(svc, 'resumeInterruptedChats').mockImplementation(async () => void order.push('resume'))
    vi.spyOn(svc, 'goalsSettingsChanged').mockImplementation(() => void order.push('rearm'))
    await svc.recoverOnBoot()
    expect(order).toEqual(['helpers', 'resume', 'rearm'])
  })

  it('a wait saved before a restart is resumed only after recoverOnBoot', async () => {
    script.limit = true
    const first = make()
    const s = first.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(first, s.id))
    first.stopAll(true)
    script.limit = false
    const restarted = make()
    expire(restarted, s.id)
    // A restart that never re-arms leaves the wait unattended: nothing continues the thread.
    await sleep(1500)
    expect(starts).toHaveLength(1)
    await restarted.recoverOnBoot()
    await until(() => !waitOf(restarted, s.id) && starts.length === 2)
    expect(starts[1]!.prompt).toContain(LIMIT_CONTINUATION)
    expect(restarted.get(s.id).state).toBe('idle')
  })
})

describe('a thread held at a usage limit', () => {
  it('waits and resumes with switching enabled when only one provider and model are available', async () => {
    script.limit = true
    const svc = make()
    vi.mocked(svc.catalog).mockResolvedValue(catalog.filter((entry) => entry.provider === 'codex'))
    const s = svc.start('t', scopeOf(cwd), 'task', { ...stay, model: 'codex-test', autoFallback: true })
    await until(() => !!waitOf(svc, s.id) && svc.get(s.id).state === 'idle')
    expect(starts.map((start) => start.provider)).toEqual(['codex'])
    expect(waitOf(svc, s.id)).toMatchObject({ provider: 'codex', accountId: 'default' })
    expect(failed(svc, s.id)).toBe(false)

    script.limit = false
    expire(svc, s.id)
    await until(() => !waitOf(svc, s.id) && svc.get(s.id).state === 'idle' && starts.length === 2)
    expect(starts[1]).toMatchObject({ provider: 'codex', prompt: LIMIT_CONTINUATION })
    expect(failed(svc, s.id)).toBe(false)
  })

  it('records the wait with its login, never fails, and shows an unknown reset as guessed', async () => {
    script.limit = true
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    expect(waitOf(svc, s.id)).toMatchObject({ guessed: true, provider: 'codex', accountId: 'default' })
    expect(svc.get(s.id).state).toBe('idle')
    expect(failed(svc, s.id)).toBe(false)
    expect(svc.events(s.id).filter((e) => e.kind === 'user')).toHaveLength(1)
  })

  it('uses the reset the provider reported, and marks it as known', async () => {
    script.limit = true
    const svc = make()
    const resetsAt = Date.now() + 90 * 60_000
    const reading: UsageReading = {
      provider: 'codex',
      window: 'five_hour',
      usedPercent: 100,
      status: 'limited',
      resetsAt,
      updatedAt: Date.now(),
    }
    svc.usage = { list: () => [reading], update: () => {} }
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    expect(waitOf(svc, s.id)).toMatchObject({ retryAt: resetsAt + 1000 })
    expect(waitOf(svc, s.id)?.guessed).toBe(false)
  })

  it('continues once the reset passes and records that the wait ended', async () => {
    script.limit = true
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    script.limit = false
    expire(svc, s.id)
    await until(() => !waitOf(svc, s.id) && svc.get(s.id).state === 'idle' && starts.length === 2)
    expect(starts[1]!.prompt).toBe(LIMIT_CONTINUATION)
    expect(svc.events(s.id).findLast((e) => e.kind === 'provider-wait')).toMatchObject({ retryAt: null })
  })

  it('keeps waiting, with a longer backoff, when the provider is still limited after the timer', async () => {
    script.limit = true
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    const first = waitOf(svc, s.id)!
    expire(svc, s.id)
    await until(() => starts.length === 2 && !!waitOf(svc, s.id) && waitOf(svc, s.id)!.retryAt! > Date.now())
    expect(waitOf(svc, s.id)!.updatedAt).toBeGreaterThan(first.updatedAt)
    expect(failed(svc, s.id)).toBe(false)
    // The retry was Ramu's own, so its failure is marked and does not count as the limit being hit a second time.
    const results = svc.events(s.id).filter((e) => e.kind === 'result')
    expect(results.map((e) => e.kind === 'result' && !!e.ownRetry)).toEqual([false, true])
  })

  it('writes the same error once while Ramu retries by itself, and again once the person tries', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(s.id).state === 'idle')
    const recorder = (svc as unknown as { parts: { recorder: { ownRetry(id: string, on: boolean): void } } }).parts
      .recorder
    const errors = () => svc.events(s.id).filter((e) => e.kind === 'error').length
    record(svc, s.id, { kind: 'error', message: 'Rate limit reached' })
    recorder.ownRetry(s.id, true)
    record(svc, s.id, { kind: 'error', message: 'Rate limit reached' })
    expect(errors()).toBe(1)
    // A different failure is news even on a retry of Ramu's own.
    record(svc, s.id, { kind: 'error', message: 'Connection reset' })
    expect(errors()).toBe(2)
    recorder.ownRetry(s.id, false)
    record(svc, s.id, { kind: 'error', message: 'Connection reset' })
    expect(errors()).toBe(3)
  })

  it('is cancelled by Stop, and nothing runs afterwards', async () => {
    script.limit = true
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    svc.stop(s.id)
    expect(waitOf(svc, s.id)).toBeNull()
    expect(groups(svc).size).toBe(0)
    script.limit = false
    await sleep(1300)
    expect(starts).toHaveLength(1)
  })

  it('is cleared when the thread is marked done, so it never resumes a done thread', async () => {
    script.limit = true
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    svc.holdThread('t')
    expect(waitOf(svc, s.id)).toBeNull()
    expect(groups(svc).size).toBe(0)
    script.limit = false
    await sleep(1300)
    expect(starts).toHaveLength(1)
  })

  it('treats a 429 whose retries ran out as a limit wait, not a failure', async () => {
    script.throws = '429 Too Many Requests: retries exhausted after 3 attempts'
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    expect(failed(svc, s.id)).toBe(false)
    expect(svc.get(s.id).state).toBe('idle')
  })

  it('keeps a prompt-too-long error as an ordinary failure', async () => {
    script.throws = 'prompt is too long: 250000 tokens > 200000 maximum'
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(s.id).state === 'failed')
    expect(waitOf(svc, s.id)).toBeNull()
  })

  it('retries a low-confidence match once before holding the thread, and never holds a misread error', async () => {
    script.low = 1
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(s.id).state === 'idle' && starts.length === 2)
    // The quiet retry worked, so the thread never entered the limit wait.
    expect(svc.events(s.id).some((e) => e.kind === 'provider-wait')).toBe(false)
    expect(svc.events(s.id).some((e) => e.kind === 'text' && e.text === 'answer 1')).toBe(true)
  })

  it('holds the thread when the low-confidence match repeats after the quiet retry', async () => {
    script.low = 5
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    expect(starts).toHaveLength(2)
    expect(failed(svc, s.id)).toBe(false)
  })
})

describe('waits shared by one provider login', () => {
  it('threads on the same login share one timer; another login has its own', async () => {
    script.limit = true
    const svc = make()
    const a = svc.start('t', scopeOf(cwd), 'one', stay)
    await until(() => !!waitOf(svc, a.id))
    const b = svc.start('t2', scopeOf(cwd), 'two', stay)
    await until(() => !!waitOf(svc, b.id))
    expect(groups(svc).size).toBe(1)
    const other = svc.start('t2', scopeOf(cwd), 'three', { ...stay, provider: 'cursor' })
    await until(() => !!waitOf(svc, other.id))
    expect([...groups(svc).keys()].sort()).toEqual(['codex:default', 'cursor:default'])
    svc.stop(a.id)
    expect(groups(svc).size).toBe(2)
    svc.stop(b.id)
    expect([...groups(svc).keys()]).toEqual(['cursor:default'])
  })

  it('resumes the first thread at once and spreads the rest at random', async () => {
    script.limit = true
    const svc = make()
    svc.waitSpread.perThreadMs = 400
    svc.waitSpread.maxMs = 400
    svc.waitSpread.random = () => 0.99
    const a = svc.start('t', scopeOf(cwd), 'one', stay)
    await until(() => !!waitOf(svc, a.id))
    const b = svc.start('t2', scopeOf(cwd), 'two', stay)
    await until(() => !!waitOf(svc, b.id))
    script.limit = false
    const before = starts.length
    expire(svc, a.id)
    expire(svc, b.id)
    await until(() => starts.length === before + 2)
    const [first, second] = starts.slice(before)
    // A lone waiter is never delayed; the second one is held back inside the spread window.
    expect(second!.at - first!.at).toBeGreaterThanOrEqual(300)
    expect(second!.at - first!.at).toBeLessThan(1500)
    await until(() => svc.get(a.id).state === 'idle' && svc.get(b.id).state === 'idle')
  })
})

describe('auto-resume policy', () => {
  it('follows the global setting when the thread has no choice, and the thread choice when it has one', async () => {
    const svc = make({ autoResume: false })
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(s.id).state === 'idle')
    expect(svc.autoResumeOf(s.id)).toBe(false)
    svc.setAutoResume(s.id, true)
    expect(svc.autoResumeOf(s.id)).toBe(true)
    expect(svc.get(s.id).settings.autoResume).toBe(true)
    svc.setAutoResume(s.id, null)
    expect(svc.get(s.id).settings).not.toHaveProperty('autoResume')
    expect(svc.autoResumeOf(s.id)).toBe(false)
    svc.preferences = () => ({
      ...DEFAULT_APP_PREFERENCES,
      fallback: { ...DEFAULT_APP_PREFERENCES.fallback, autoResume: true },
    })
    expect(svc.autoResumeOf(s.id)).toBe(true)
  })

  it('does not drop or set the thread choice when other settings are saved', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(s.id).state === 'idle')
    svc.setAutoResume(s.id, false)
    await svc.configure(s.id, { ...stay, access: 'edits' })
    expect(svc.get(s.id).settings).toMatchObject({ access: 'edits', autoResume: false })
    await svc.configure(s.id, { ...stay, access: 'full', autoResume: true })
    expect(svc.get(s.id).settings.autoResume).toBe(false)
  })

  it('with auto-resume off records the wait, schedules no retry and never fails the thread', async () => {
    script.limit = true
    const svc = make({ autoResume: false })
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    expect(groups(svc).size).toBe(0)
    expect(svc.get(s.id).state).toBe('idle')
    script.limit = false
    expire(svc, s.id)
    await sleep(1500)
    expect(starts).toHaveLength(1)
    expect(waitOf(svc, s.id)).not.toBeNull()
    expect(failed(svc, s.id)).toBe(false)
  })

  it('keeps messages typed during the wait queued until the user resumes', async () => {
    script.limit = true
    const svc = make({ autoResume: false })
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    await svc.send(s.id, 'typed during the limit')
    expect(svc.queued(s.id).map((m) => m.text)).toEqual(['typed during the limit'])
    script.limit = false
    const result = await svc.retryLimitNow(s.id)
    expect(result.resumed).toBe(true)
    await until(() => svc.queued(s.id).length === 0 && svc.get(s.id).state === 'idle')
    expect(
      svc
        .events(s.id)
        .filter((e) => e.kind === 'user')
        .at(-1),
    ).toMatchObject({ text: 'typed during the limit' })
  })

  it('announces a known reset once when nothing will continue the thread, and not again after a restart', async () => {
    script.limit = true
    const svc = make({ autoResume: false })
    const resetsAt = Date.now() + 300
    const reading: UsageReading = {
      provider: 'codex',
      window: 'five_hour',
      usedPercent: 100,
      status: 'limited',
      resetsAt,
      updatedAt: Date.now(),
    }
    svc.usage = { list: () => [reading], update: () => {} }
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    await until(() => waitOf(svc, s.id)?.resetNotifiedAt !== undefined, 4000)
    expect(svc.events(s.id).filter((e) => e.kind === 'provider-wait' && e.resetNotifiedAt !== undefined)).toHaveLength(
      1,
    )
    expect(starts).toHaveLength(1)
    svc.stopAll(true)
    const restarted = make({ autoResume: false })
    await restarted.recoverOnBoot()
    await sleep(300)
    expect(timers(restarted).size).toBe(0)
    expect(
      restarted.events(s.id).filter((e) => e.kind === 'provider-wait' && e.resetNotifiedAt !== undefined),
    ).toHaveLength(1)
  })

  it('turning auto-resume on re-arms an existing wait, and off drops its timer, at once', async () => {
    script.limit = true
    let autoResume = false
    const svc = make()
    svc.preferences = () => ({
      ...DEFAULT_APP_PREFERENCES,
      fallback: { ...DEFAULT_APP_PREFERENCES.fallback, autoResume },
    })
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    expect(groups(svc).size).toBe(0)
    autoResume = true
    svc.goalsSettingsChanged()
    expect(groups(svc).size).toBe(1)
    script.limit = false
    expire(svc, s.id)
    await until(() => !waitOf(svc, s.id) && starts.length === 2)
    // Off again for a fresh wait: the timer that was armed is dropped.
    script.limit = true
    await svc.send(s.id, 'again')
    await until(() => !!waitOf(svc, s.id))
    expect(groups(svc).size).toBe(1)
    autoResume = false
    svc.goalsSettingsChanged()
    expect(groups(svc).size).toBe(0)
  })

  it('a thread override re-arms or clears only that thread, with the global value left alone', async () => {
    script.limit = true
    const svc = make({ autoResume: false })
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    expect(groups(svc).size).toBe(0)
    svc.setAutoResume(s.id, true)
    expect(groups(svc).size).toBe(1)
    svc.setAutoResume(s.id, false)
    expect(groups(svc).size).toBe(0)
    svc.setAutoResume(s.id, null)
    expect(groups(svc).size).toBe(0)
  })

  it('sub-agents follow their parent: its own choice, else the live global value', async () => {
    const svc = make({ autoResume: true })
    const parent = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(parent.id).state === 'idle')
    const create = (svc as unknown as { createSession: (...a: unknown[]) => { id: string } }).createSession
    const child = create.call(svc, 't', scopeOf(cwd), stay, 'idle', parent.id)
    expect(svc.autoResumeOf(child.id)).toBe(true)
    svc.setAutoResume(parent.id, false)
    expect(svc.autoResumeOf(child.id)).toBe(false)
    svc.setAutoResume(parent.id, null)
    svc.preferences = () => ({
      ...DEFAULT_APP_PREFERENCES,
      fallback: { ...DEFAULT_APP_PREFERENCES.fallback, autoResume: false },
    })
    expect(svc.autoResumeOf(child.id)).toBe(false)
    // The child's own choice wins.
    svc.setAutoResume(child.id, true)
    expect(svc.autoResumeOf(child.id)).toBe(true)
  })

  it('sessions and preferences saved before the setting existed behave as auto-resume on', async () => {
    const legacy = { provider: 'claude-code', model: '', effort: null, access: 'full', autoFallback: false }
    db.prepare(
      "INSERT INTO agent_sessions (id, task_id, repo_id, provider, cwd, covers, state, created_at, settings) VALUES ('old', 't', 'r', 'claude-code', ?, ?, 'idle', 0, ?)",
    ).run(cwd, JSON.stringify([cwd]), JSON.stringify(legacy))
    const svc = make()
    svc.preferences = () => ({ ...DEFAULT_APP_PREFERENCES, fallback: { switchAt: null } as AppPreferences['fallback'] })
    expect(svc.autoResumeOf('old')).toBe(true)
  })
})

const opencode: ProviderCatalog = {
  provider: 'opencode',
  models: [{ provider: 'opencode', id: 'oc', name: 'OC', efforts: ['low'], defaultEffort: 'low', isDefault: true }],
}
const limitedReading: UsageReading = {
  provider: 'codex',
  window: 'five_hour',
  usedPercent: 100,
  status: 'limited',
  updatedAt: Date.now(),
}

describe('a model or login the person picks', () => {
  it('turns automatic fallback off for the thread, and leaves an idle thread idle until the next send', async () => {
    const svc = make()
    vi.mocked(svc.catalog).mockResolvedValue([...catalog, opencode])
    const s = svc.start('t', scopeOf(cwd), 'task', { ...stay, autoFallback: true })
    await until(() => svc.get(s.id).state === 'idle' && starts.length === 1)
    await svc.configure(s.id, { ...stay, provider: 'opencode', model: 'oc', effort: 'low', autoFallback: true })
    await sleep(50)
    expect(starts).toHaveLength(1)
    expect(svc.get(s.id).settings).toMatchObject({ provider: 'opencode', autoFallback: false })
    // A change of effort or access alone is not a new choice of model, and fallback can be turned back on.
    await svc.configure(s.id, { ...svc.get(s.id).settings, autoFallback: true })
    expect(svc.get(s.id).settings.autoFallback).toBe(true)
  })

  it('is never left for a fallback model: a limit on it waits for its reset', async () => {
    const svc = make({ autoResume: false })
    vi.mocked(svc.catalog).mockResolvedValue([catalog[1]!, opencode])
    const s = svc.start('t', scopeOf(cwd), 'task', { ...stay, provider: 'opencode', model: 'oc', autoFallback: true })
    await until(() => svc.get(s.id).state === 'idle' && starts.length === 1)
    await svc.configure(s.id, { ...stay, autoFallback: true })
    script.limitOn = 'codex'
    await svc.send(s.id, 'next')
    await until(() => !!waitOf(svc, s.id))
    await sleep(50)
    expect(waitOf(svc, s.id)).toMatchObject({ provider: 'codex' })
    expect(svc.get(s.id).provider).toBe('codex')
    expect(starts.map((start) => start.provider)).toEqual(['opencode', 'codex'])
  })
})

describe('a model or login changed on a thread held at a limit', () => {
  it('tries the unfinished request on the new choice at once, and says so', async () => {
    script.limit = true
    const svc = make({ autoResume: false })
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    const before = starts.length
    script.limit = false
    await svc.configure(s.id, { ...stay, model: 'codex-test' })
    await until(() => starts.length > before && svc.get(s.id).state === 'idle')
    expect(waitOf(svc, s.id)).toBeNull()
    expect(svc.get(s.id).settings.model).toBe('codex-test')
    expect(svc.events(s.id).findLast((e) => e.kind === 'settings')).toMatchObject({ reason: RESUME_ON_CHOICE })
  })

  it('waits for the chosen login when it is at its own limit, and resumes there, never elsewhere', async () => {
    script.limit = true
    const svc = make({ autoResume: true })
    vi.mocked(svc.catalog).mockResolvedValue([...catalog, opencode])
    const resetsAt = Date.now() + 2 * 3_600_000
    svc.usage = {
      list: () => [{ ...limitedReading, provider: 'opencode', resetsAt }],
      update: () => {},
    }
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    const before = starts.length
    await svc.configure(s.id, { ...stay, provider: 'opencode', model: 'oc', effort: 'low', autoFallback: true })
    await sleep(50)
    // Trying it would only meet its limit again: the thread waits for that one's reset instead.
    expect(starts.length).toBe(before)
    expect(waitOf(svc, s.id)).toMatchObject({ provider: 'opencode', retryAt: resetsAt + 1000, guessed: false })
    expect(svc.events(s.id).findLast((e) => e.kind === 'settings')).toMatchObject({ reason: WAIT_ON_CHOICE })
    expect(svc.get(s.id).settings).toMatchObject({ provider: 'opencode', autoFallback: false })
    script.limit = false
    expire(svc, s.id)
    await until(() => !waitOf(svc, s.id) && starts.length > before && svc.get(s.id).state === 'idle')
    expect(starts.slice(before).map((start) => start.provider)).toEqual(['opencode'])
  })

  it('keeps the choice for every later turn: a limit there waits for it instead of falling back', async () => {
    script.limit = true
    const svc = make({ autoResume: true })
    vi.mocked(svc.catalog).mockResolvedValue([...catalog, opencode])
    const s = svc.start('t', scopeOf(cwd), 'task', { ...stay, provider: 'opencode', model: 'oc' })
    await until(() => !!waitOf(svc, s.id))
    await svc.configure(s.id, { ...stay, autoFallback: true })
    // The resumed turn meets a limit on the chosen model too.
    await until(() => starts.filter((start) => start.provider === 'codex').length === 1 && !!waitOf(svc, s.id))
    await sleep(50)
    expect(waitOf(svc, s.id)).toMatchObject({ provider: 'codex' })
    expect(svc.get(s.id).settings).toMatchObject({ provider: 'codex', autoFallback: false })
    expect(starts.map((start) => start.provider)).not.toContain('claude-code')
    expect(starts.filter((start) => start.provider === 'opencode')).toHaveLength(1)
  })

  it('applies a change on an idle thread without trying anything', async () => {
    const svc = make({ autoResume: false })
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(s.id).state === 'idle')
    const before = starts.length
    await svc.configure(s.id, { ...stay, model: 'codex-test' })
    await sleep(50)
    expect(starts.length).toBe(before)
    expect(svc.get(s.id).settings.model).toBe('codex-test')
    expect(svc.events(s.id).findLast((e) => e.kind === 'settings')).not.toMatchObject({ reason: RESUME_ON_CHOICE })
  })

  it('keeps waiting when only the effort changes, which meets the same limit', async () => {
    script.limit = true
    const svc = make({ autoResume: false })
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    const before = starts.length
    await svc.configure(s.id, { ...stay, effort: 'low' })
    await sleep(50)
    expect(starts.length).toBe(before)
    expect(waitOf(svc, s.id)).not.toBeNull()
  })
})

describe('a thread held at a usage limit moved to the default login', () => {
  const twoLogins = (svc: AgentService) => {
    const base = svc.preferences!
    svc.preferences = () => ({
      ...base()!,
      providerBinaries: { codex: { binary: '', accounts: [{ id: 'work', label: 'Work' }], accountId: 'work' } },
    })
  }

  // The default login is an account of its own: a request naming it must not be read as naming none.
  it('takes the login picked and carries on there', async () => {
    script.limit = true
    const svc = make({ autoResume: false })
    twoLogins(svc)
    const s = svc.start('t', scopeOf(cwd), 'task', { ...stay, accountId: 'work' })
    await until(() => !!waitOf(svc, s.id))
    const before = starts.length
    script.limit = false

    const updated = await svc.configure(s.id, { ...stay, accountId: 'default' })

    expect(updated.settings.accountId ?? 'default').toBe('default')
    await until(() => !waitOf(svc, s.id) && starts.length > before && svc.get(s.id).state === 'idle')
    expect(svc.get(s.id).settings.accountId ?? 'default').toBe('default')
  })
})

describe('agent.retryLimitNow', () => {
  const reading = (patch: Partial<UsageReading>): UsageReading => ({
    provider: 'codex',
    window: 'five_hour',
    usedPercent: 100,
    status: 'limited',
    updatedAt: Date.now(),
    ...patch,
  })
  const withUsage = (svc: AgentService, readings: () => UsageReading[]) => {
    svc.usage = { list: () => readings(), update: () => {} }
  }

  it('does nothing for a thread that is not at a limit', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(s.id).state === 'idle')
    expect(await svc.retryLimitNow(s.id)).toEqual({ resumed: false, retryAt: null, guessed: false })
  })

  it('resumes when fresh usage shows room', async () => {
    script.limit = true
    const svc = make()
    let readings = [reading({})]
    withUsage(svc, () => readings)
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    script.limit = false
    readings = [reading({ status: 'ok', usedPercent: 10, updatedAt: Date.now() + 1 })]
    expect((await svc.retryLimitNow(s.id)).resumed).toBe(true)
    await until(() => !waitOf(svc, s.id) && svc.get(s.id).state === 'idle' && starts.length === 2)
  })

  it('tries anyway while the readings still say limited, and waits again with the reset when it is', async () => {
    script.limit = true
    const svc = make()
    const resetsAt = Date.now() + 2 * 3_600_000
    withUsage(svc, () => [reading({ resetsAt })])
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    // The plan may have been upgraded or the login switched: Try anyway sends rather than trusting the readings.
    expect((await svc.retryLimitNow(s.id)).resumed).toBe(true)
    await until(() => starts.length === 2 && !!waitOf(svc, s.id))
    expect(waitOf(svc, s.id)).toMatchObject({ retryAt: resetsAt + 1000, guessed: false })
    expect(failed(svc, s.id)).toBe(false)
  })

  it('tries for real when the only limit reading is one Ramu inferred from a notice', async () => {
    script.limit = true
    const svc = make()
    withUsage(svc, () => [reading({ source: 'notice', resetsAt: Date.now() + 3_600_000 })])
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    script.limit = false
    expect((await svc.retryLimitNow(s.id)).resumed).toBe(true)
    await until(() => !waitOf(svc, s.id) && svc.get(s.id).state === 'idle')
  })

  it('goes back into the wait, not to failed, when the retried provider is still limited', async () => {
    script.limit = true
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    expect((await svc.retryLimitNow(s.id)).resumed).toBe(true)
    await until(() => starts.length === 2 && !!waitOf(svc, s.id))
    expect(failed(svc, s.id)).toBe(false)
  })

  it('continues on another provider: a thread that did nothing yet starts over there with its first message as it was', async () => {
    script.limit = true
    const svc = make()
    vi.spyOn(svc, 'catalog').mockResolvedValue([
      ...catalog,
      {
        provider: 'opencode',
        models: [
          { provider: 'opencode', id: 'oc', name: 'OC', efforts: ['low'], defaultEffort: 'low', isDefault: true },
        ],
      },
    ])
    // Codex is limited; nothing is known about the other provider.
    withUsage(svc, () => [reading({ resetsAt: Date.now() + 3_600_000 })])
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    script.limit = false
    await svc.configure(s.id, { ...stay, provider: 'opencode', model: 'oc', effort: 'low' })
    expect(svc.get(s.id).provider).toBe('opencode')
    await until(() => starts.length === 2 && !waitOf(svc, s.id) && svc.get(s.id).state === 'idle')
    expect(starts[1]).toMatchObject({ provider: 'opencode', resume: null })
    expect(starts[1]!.prompt).toBe(starts[0]!.prompt)
    expect(failed(svc, s.id)).toBe(false)
  })

  it('works with auto-resume off, and resuming a waiting goal clears the wait', async () => {
    script.limit = true
    const svc = make({ autoResume: false })
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    svc.setGoal(s.id, 'Ship it', true)
    script.limit = false
    svc.controlGoal(s.id, 'resume')
    expect(waitOf(svc, s.id)).toBeNull()
  })
})

describe('sub-agents at a usage limit', () => {
  const parentOf = async (svc: AgentService) => {
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(s.id).state === 'idle')
    return s
  }

  it('a helper wait saved before a restart is re-armed, though helpers are not top-level threads', async () => {
    const svc = make()
    const parent = await parentOf(svc)
    const create = (svc as unknown as { createSession: (...a: unknown[]) => { id: string } }).createSession
    const child = create.call(svc, 't', scopeOf(cwd), stay, 'idle', parent.id)
    record(svc, child.id, { kind: 'provider-wait', retryAt: Date.now() - 1, updatedAt: Date.now(), guessed: true })
    svc.goalsSettingsChanged()
    await until(() => starts.some((s) => s.prompt === LIMIT_CONTINUATION))
    await until(() => !waitOf(svc, child.id))
  })
})

describe('background analysis at a usage limit', () => {
  const limitedFactory =
    (until: { ok: boolean }): AgentRunnerFactory =>
    (_scope, _settings, emit) => ({
      start: async () => {
        if (until.ok) {
          emit({ kind: 'text', text: 'the answer' })
          emit({ kind: 'result', text: 'done', isError: false, costUsd: null })
        } else emit({ kind: 'result', text: 'usage limit', isError: true, costUsd: null }, true)
      },
      send: async () => {},
      steer: async () => {},
      interrupt: async () => {},
      stop: async () => {},
      replyPermission: () => {},
      replyQuestion: () => {},
    })
  const codex: AgentSettings = { ...DEFAULT_AGENT_SETTINGS, provider: 'codex', autoFallback: false, access: 'full' }
  const analysis = (state: { ok: boolean }, resetsInMs?: number) => {
    const svc = new AgentService(db, () => {}, noClaude, limitedFactory(state))
    vi.spyOn(svc, 'catalog').mockResolvedValue(catalog)
    svc.preferences = () => DEFAULT_APP_PREFERENCES
    svc.usage = {
      list: () =>
        resetsInMs === undefined
          ? []
          : [
              {
                provider: 'codex',
                window: 'five_hour',
                usedPercent: 100,
                status: 'limited',
                resetsAt: Date.now() + resetsInMs,
                updatedAt: Date.now(),
              },
            ],
      update: () => {},
    }
    services.push(svc)
    return svc
  }

  it('reports a limit as a pause with its reset, not as an error string', async () => {
    const svc = analysis({ ok: false }, 3_600_000)
    const error = await svc.analyze('prompt', codex).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ProviderLimitError)
    expect((error as ProviderLimitError).resetsAt).toBeGreaterThan(Date.now())
    expect((error as Error).message).toMatch(/usage limit/i)
  })

  it('waits out the limit and retries when the work can be deferred', async () => {
    const state = { ok: false }
    const svc = analysis(state, 50)
    const waits: (number | null)[] = []
    const result = svc.analyze('prompt', codex, undefined, { defer: { onWait: (at) => waits.push(at) } })
    setTimeout(() => (state.ok = true), 200)
    expect((await result).message).toBe('the answer')
    expect(waits[0]).toEqual(expect.any(Number))
    expect(waits.at(-1)).toBeNull()
  })

  it('does not wait when auto-resume is off, or past the longest wait', async () => {
    const svc = analysis({ ok: false }, 50)
    svc.preferences = () => ({
      ...DEFAULT_APP_PREFERENCES,
      fallback: { ...DEFAULT_APP_PREFERENCES.fallback, autoResume: false },
    })
    await expect(svc.analyze('prompt', codex, undefined, { defer: true })).rejects.toBeInstanceOf(ProviderLimitError)
    svc.preferences = () => DEFAULT_APP_PREFERENCES
    await expect(svc.analyze('prompt', codex, undefined, { defer: { maxWaitMs: 100 } })).rejects.toBeInstanceOf(
      ProviderLimitError,
    )
  })

  it('stops waiting when the caller aborts', async () => {
    const svc = analysis({ ok: false }, 60_000)
    const abort = new AbortController()
    const result = svc.analyze('prompt', codex, undefined, { defer: true, signal: abort.signal })
    setTimeout(() => abort.abort(), 100)
    await expect(result).rejects.toThrow(/stopped/)
  })

  it('treats a low-confidence match as an ordinary error and never waits on it', async () => {
    const factory: AgentRunnerFactory = (_scope, _settings, emit) => ({
      start: async () => emit({ kind: 'result', text: 'rate limit?', isError: true, costUsd: null }, 'low'),
      send: async () => {},
      steer: async () => {},
      interrupt: async () => {},
      stop: async () => {},
      replyPermission: () => {},
      replyQuestion: () => {},
    })
    const svc = new AgentService(db, () => {}, noClaude, factory)
    vi.spyOn(svc, 'catalog').mockResolvedValue(catalog)
    services.push(svc)
    const error = await svc.analyze('prompt', codex, undefined, { defer: true }).catch((e: unknown) => e)
    expect(error).not.toBeInstanceOf(ProviderLimitError)
  })
})

describe('notifying that a limit reset', () => {
  it('sends one push when the reset passed and auto-resume is off', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ramu-push-'))
    try {
      const fetched: unknown[] = []
      const push = new MobilePush(join(dir, 'push.json'), () => [{ id: 'phone' }], (async (
        _url: unknown,
        init: { body: string },
      ) => {
        fetched.push(JSON.parse(init.body))
        return { ok: true, json: async () => ({ data: [{ status: 'ok' }] }) }
      }) as unknown as typeof fetch)
      push.register('phone', 'ExponentPushToken[abcdefghijklmnop]', 'computer')
      const session = { id: 's', taskId: 't', parentId: null } as never
      push.observe(session, { kind: 'provider-wait', retryAt: 10, updatedAt: 1 })
      expect(fetched).toHaveLength(0)
      push.observe(session, { kind: 'provider-wait', retryAt: 10, updatedAt: 1, resetNotifiedAt: 20 })
      await until(() => fetched.length === 1)
      expect(fetched[0]).toMatchObject({ data: { kind: 'input', sessionId: 's' } })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('early tries at a limit', () => {
  it('back off from five minutes to an hour, so a reading that shows room the provider denies cannot loop', () => {
    expect([1, 2, 3, 4, 5, 9].map((count) => earlyTryBackoff(count) / 60_000)).toEqual([5, 10, 20, 40, 60, 60])
  })
})

describe('a dropped connection overnight', () => {
  it('waits and continues by itself instead of failing the thread or blocking its goal', async () => {
    const svc = make({ autoResume: false })
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(s.id).state === 'idle')
    svc.setGoal(s.id, 'Ship it', true)
    script.throws = 'fetch failed: getaddrinfo ENOTFOUND api.example.com'
    await svc.submit(s.id, 'next step', 'queue')
    await until(() => !!waitOf(svc, s.id))
    // Recorded: the error itself and a wait that says it is the connection, retried even with auto-resume off.
    expect(svc.events(s.id).some((e) => e.kind === 'error' && e.message.includes('ENOTFOUND'))).toBe(true)
    expect(waitOf(svc, s.id)).toMatchObject({ cause: 'network', guessed: true })
    expect(failed(svc, s.id)).toBe(false)
    expect(svc.getGoal(s.id)?.status).not.toBe('blocked')
    expect(groups(svc).size).toBe(1)
    script.throws = null
    expire(svc, s.id)
    await until(() => !waitOf(svc, s.id) && svc.get(s.id).state === 'idle' && starts.length === 3)
    expect(failed(svc, s.id)).toBe(false)
  })

  it('keeps the wait when the model list cannot be read as it fires, as just after a wake', async () => {
    script.limit = true
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, s.id))
    vi.mocked(svc.catalog).mockRejectedValueOnce(new Error('fetch failed'))
    script.limit = false
    expire(svc, s.id)
    await sleep(1500)
    expect(failed(svc, s.id)).toBe(false)
    expect(waitOf(svc, s.id)).not.toBeNull()
    expect(groups(svc).size).toBe(1)
  })

  it('is kept across a restart, then continues', async () => {
    const first = make()
    const s = first.start('t', scopeOf(cwd), 'task', stay)
    await until(() => first.get(s.id).state === 'idle')
    script.throws = 'socket hang up'
    await first.submit(s.id, 'next step', 'queue')
    await until(() => !!waitOf(first, s.id))
    first.stopAll(true)
    script.throws = null
    const restarted = make()
    expire(restarted, s.id)
    await restarted.recoverOnBoot()
    await until(() => !waitOf(restarted, s.id) && starts.length === 3)
    expect(starts[2]!.prompt).toContain(LIMIT_CONTINUATION)
  })

  it('still fails on an error that is not the connection', async () => {
    const svc = make()
    script.throws = 'Invalid API key: authentication failed'
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => failed(svc, s.id))
    expect(waitOf(svc, s.id)).toBeNull()
  })
})

describe('the host sleeping', () => {
  it('records the gap on a thread that waits or has a goal, not on an idle one, and re-arms its wait', async () => {
    script.limit = true
    const svc = make()
    const waiting = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(svc, waiting.id))
    script.limit = false
    const idle = svc.start('t2', scopeOf(cwd), 'other', stay)
    await until(() => svc.get(idle.id).state === 'idle')
    const touched = svc.hostSlept(1_000, 2_000)
    expect(touched).toEqual([waiting.id])
    expect(svc.events(waiting.id).filter((e) => e.kind === 'host-slept')).toEqual([
      expect.objectContaining({ kind: 'host-slept', from: 1_000, to: 2_000 }),
    ])
    expect(svc.events(idle.id).some((e) => e.kind === 'host-slept')).toBe(false)
    // Its wait fell due while the host slept: re-armed on waking, it continues now.
    expire(svc, waiting.id)
    await until(() => !waitOf(svc, waiting.id) && starts.length === 3)
  })
})

describe('work Ramu resumes by itself waits for room', () => {
  /** A loaded host's line: it lets one start through, and the next only a while later. */
  const line = (svc: AgentService) => {
    const room = testRoom()
    room.take = () => void (room.apart = 'processor')
    const queue = new AdmissionQueue({ room })
    svc.admission = queue
    return { room, queue }
  }

  it('resumes the chats a restart interrupted one after another on a loaded host', async () => {
    script.hang = true
    const first = make()
    const a = first.start('t', scopeOf(cwd), 'task a', stay)
    const b = first.start('t2', scopeOf(cwd), 'task b', stay)
    await until(() => starts.length === 2)
    first.stopAll(true)
    script.hang = false
    const restarted = make()
    restarted.markRestoredOnBoot()
    const { queue } = line(restarted)
    await restarted.recoverOnBoot()
    await until(() => starts.length === 3)
    expect(queue.queued()).toEqual(['t2'])
    expect(restarted.isRecoveryPending(b.id)).toBe(true)
    // Asking again on a later tick starts nothing and leaves it where it was.
    await restarted.resumeInterruptedChats()
    expect(starts).toHaveLength(3)
    queue.startNow('t2')
    await until(() => starts.length === 4)
    expect(restarted.isRecoveryPending(a.id)).toBe(false)
    expect(restarted.isRecoveryPending(b.id)).toBe(false)
    queue.stop()
  })

  it('holds a thread whose usage limit reset until there is room', async () => {
    script.limit = true
    const first = make()
    const s = first.start('t', scopeOf(cwd), 'task', stay)
    await until(() => !!waitOf(first, s.id))
    first.stopAll(true)
    script.limit = false
    const restarted = make()
    const { room, queue } = line(restarted)
    room.now = { why: 'memory' }
    expire(restarted, s.id)
    await restarted.recoverOnBoot()
    await until(() => queue.waiting('t'))
    expect(starts).toHaveLength(1)
    room.now = null
    queue.pump()
    await until(() => starts.length === 2 && !waitOf(restarted, s.id))
    queue.stop()
  })

  it('closes an agent that rested a while, keeps its thread as it was, and resumes it with the next message', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(s.id).state === 'idle')
    const runners = (svc as unknown as { parts: { registry: { runners: Map<string, unknown> } } }).parts.registry
      .runners
    const record = (event: Record<string, unknown>) =>
      (svc as unknown as { record(id: string, event: unknown): void }).record(s.id, event)
    // Rested only a moment, or on someone's screen: it stays.
    expect(svc.closeRested(() => false)).toBe(0)
    // So does one with a question open, work of its own running, or that set itself to wake up.
    record({ kind: 'question', requestId: 'q', questions: [] })
    expect(svc.closeRested(() => true)).toBe(0)
    record({ kind: 'request-resolved', requestId: 'q', outcome: 'answered' })
    record({ kind: 'tool-use', toolUseId: 'w', name: 'ScheduleWakeup', summary: '' })
    expect(svc.closeRested(() => true)).toBe(0)
    db.prepare("DELETE FROM agent_events WHERE json_extract(event, '$.toolUseId') = 'w'").run()
    expect(runners.has(s.id)).toBe(true)

    expect(svc.closeRested(() => true)).toBe(1)
    expect(runners.has(s.id)).toBe(false)
    expect(svc.get(s.id).state).toBe('idle')
    expect(svc.queuePaused(s.id)).toBe(false)
    await svc.submit(s.id, 'one more thing', 'queue')
    await until(() => starts.length === 2)
    expect(starts[1]!.resume).toBe('native-1')
  })

  it('closes a done thread’s resting agent, and its next message starts one again', async () => {
    const svc = make()
    const s = svc.start('t', scopeOf(cwd), 'task', stay)
    await until(() => svc.get(s.id).state === 'idle')
    const runners = (svc as unknown as { parts: { registry: { runners: Map<string, unknown> } } }).parts.registry
      .runners
    expect(runners.has(s.id)).toBe(true)
    svc.holdThread('t')
    svc.releaseIdle('t')
    expect(runners.has(s.id)).toBe(false)
    expect(svc.get(s.id).state).toBe('idle')
    await svc.submit(s.id, 'one more thing', 'queue', [], undefined, true)
    await until(() => starts.length === 2)
  })
})
