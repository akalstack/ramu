import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { MAX_CHECK_FIXES, ScheduleService, scheduleSchema } from '../src/background/schedules'
import type { VerifyResult } from '../src/agent/goalProbes'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type ScheduleInput, type ScheduleStep } from '@ramu/shared/types'
import type { AgentService } from '../src/agent'

const at = (s: string) => Date.parse(s)
const DUE = at('2026-10-10T03:00:00Z')
let db: Db, dir: string, ws: Workspace
// The run thread's session state; a message sent into it starts a turn.
let state: string
let submit: ReturnType<typeof vi.fn>
// What the check command does next, one result per run of it.
let checks: VerifyResult[]
let verify: ReturnType<typeof vi.fn>
// The person's answer to the approval card, once given.
let answer: { outcome?: string; answers: Record<string, string> }
let ask: ReturnType<typeof vi.fn>
let agents: AgentService

const input = (steps?: ScheduleStep[]): ScheduleInput => ({
  name: 'Nightly',
  prompt: 'Triage new issues',
  projectId: NO_PROJECT,
  timezone: 'Asia/Jakarta',
  rule: { kind: 'daily', time: '09:00' },
  missedPolicy: 'latest',
  settings: DEFAULT_AGENT_SETTINGS,
  ...(steps ? { steps } : {}),
})
const pass: VerifyResult = { ok: true, code: 0, timedOut: false, output: 'all passed' }
const fail = (output: string): VerifyResult => ({ ok: false, code: 1, timedOut: false, output })

beforeEach(() => {
  db = openDb(':memory:')
  dir = mkdtempSync(join(tmpdir(), 'ramu-schedule-steps-'))
  ws = new Workspace(db, join(dir, 'worktrees'))
  state = 'running'
  checks = []
  answer = { answers: {} }
  submit = vi.fn(async () => {
    state = 'running'
  })
  verify = vi.fn(async () => checks.shift() ?? pass)
  ask = vi.fn(() => 'approval')
  agents = {
    validateSettings: async () => {},
    startReviewed: vi.fn(() => ({ id: 'session' })),
    isRecoveryPending: () => false,
    providerWait: () => null,
    autoResumeOf: () => true,
    getGoal: () => null,
    queued: () => [],
    get: () => ({ id: 'session', state, cwd: dir }),
    list: () => [{ id: 'session', parentId: null }],
    submit,
    goalProbes: { snapshot: async () => null, verify },
    askScheduleApproval: ask,
    questionStatus: () => ({
      request: {
        questions: [{ id: 'approve', options: [{ label: 'Approve' }, { label: 'Decline' }] }],
      },
      waiting: false,
      drafts: {},
      ...answer,
    }),
    closeQuestion: vi.fn(),
  } as unknown as AgentService
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

/** Saves the schedule, starts its run on the prompt and lets the prompt's turn finish. */
async function started(service: ScheduleService, steps?: ScheduleStep[]) {
  const s = service.save(input(steps), undefined, at('2026-10-09T00:00:00Z'))
  await service.tick(DUE)
  state = 'idle'
  return s
}
const run = (service: ScheduleService, id: string) => service.runs(id)[0]!
const sent = () => submit.mock.calls.map((call) => call[1] as string)

describe('steps in a schedule', () => {
  it('runs a schedule without steps exactly as before', async () => {
    const service = new ScheduleService(db, ws, agents, () => {})
    const s = await started(service)
    expect(service.get(s.id)).not.toHaveProperty('steps')
    await service.tick(DUE + 60_000)
    expect(run(service, s.id).status).toBe('completed')
    expect(run(service, s.id)).not.toHaveProperty('step')
    expect(submit).not.toHaveBeenCalled()
    expect(db.prepare("SELECT 1 FROM app_state WHERE key LIKE 'schedule-run-steps:%'").get()).toBeUndefined()
  })

  it('refuses more than ten steps and an empty one', () => {
    expect(() => scheduleSchema.parse(input(Array(11).fill({ kind: 'ask', prompt: 'More' })))).toThrow()
    expect(() => scheduleSchema.parse(input([{ kind: 'check', command: '  ' }]))).toThrow()
  })

  it('sends each ask step into the run thread once the step before has finished', async () => {
    const service = new ScheduleService(db, ws, agents, () => {})
    const s = await started(service, [
      { kind: 'ask', prompt: 'Fix the easy ones' },
      { kind: 'ask', prompt: 'Summarise' },
    ])
    expect(run(service, s.id).step).toEqual({ at: 1, count: 3, kind: 'prompt' })
    await service.tick(DUE + 60_000)
    expect(submit).toHaveBeenCalledWith('session', 'Fix the easy ones', 'queue', [], undefined, true, {
      kind: 'ramu',
      title: 'Scheduled step: {0}',
      values: { 0: 'Nightly' },
      detail: 'Fix the easy ones',
    })
    expect(run(service, s.id)).toMatchObject({ status: 'running', step: { at: 2, count: 3, kind: 'ask' } })
    // Still working on step 2: nothing more is sent.
    await service.tick(DUE + 120_000)
    expect(submit).toHaveBeenCalledTimes(1)
    state = 'idle'
    await service.tick(DUE + 180_000)
    expect(sent()).toEqual(['Fix the easy ones', 'Summarise'])
    state = 'idle'
    await service.tick(DUE + 240_000)
    expect(run(service, s.id)).toMatchObject({ status: 'completed', step: { at: 3, count: 3 } })
  })

  it('keeps the steps a run started with when the schedule is edited mid-run', async () => {
    const service = new ScheduleService(db, ws, agents, () => {})
    const s = await started(service, [{ kind: 'ask', prompt: 'Old step' }])
    service.save(input([{ kind: 'ask', prompt: 'New step' }]), s.id, DUE)
    await service.tick(DUE + 60_000)
    expect(sent()).toEqual(['Old step'])
  })

  it('stops at a failed step instead of going on', async () => {
    const service = new ScheduleService(db, ws, agents, () => {})
    const s = await started(service, [{ kind: 'ask', prompt: 'Fix the easy ones' }])
    state = 'failed'
    // The fake session has no row of its own, so the event goes in without one.
    db.exec('PRAGMA foreign_keys = OFF')
    db.exec(
      `INSERT INTO agent_events (session_id, seq, event) VALUES ('session', 1, '{"kind":"error","message":"Provider crashed"}')`,
    )
    await service.tick(DUE + 60_000)
    expect(run(service, s.id)).toMatchObject({ status: 'failed', error: 'Provider crashed' })
    expect(submit).not.toHaveBeenCalled()
  })

  it('hands a failed check back to the agent, runs it again after the fix, and goes on when it passes', async () => {
    const service = new ScheduleService(db, ws, agents, () => {})
    checks = [fail('1 test failed: login.test.ts'), pass]
    const s = await started(service, [
      { kind: 'check', command: 'pnpm test' },
      { kind: 'ask', prompt: 'Write the summary' },
    ])
    await service.tick(DUE + 60_000)
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1))
    expect(verify).toHaveBeenCalledWith(dir, 'pnpm test', expect.any(AbortSignal))
    expect(sent()[0]).toContain('The check `pnpm test` exited with code 1')
    expect(sent()[0]).toContain('1 test failed: login.test.ts')
    expect(run(service, s.id)).toMatchObject({ status: 'running', step: { at: 2, count: 3, kind: 'check' } })
    // The fix's turn ends; the check runs again, passes, and the next step goes out.
    state = 'idle'
    await service.tick(DUE + 120_000)
    await vi.waitFor(() => expect(sent()).toEqual([expect.any(String), 'Write the summary']))
    expect(verify).toHaveBeenCalledTimes(2)
    state = 'idle'
    await service.tick(DUE + 180_000)
    expect(run(service, s.id).status).toBe('completed')
  })

  it('fails the run with the check output once the fixes are used up, and counts it towards pausing', async () => {
    const service = new ScheduleService(db, ws, agents, () => {})
    checks = Array(MAX_CHECK_FIXES + 1).fill(fail('expected 2, got 3'))
    const s = await started(service, [{ kind: 'check', command: 'pnpm test' }])
    for (let i = 1; i <= MAX_CHECK_FIXES; i++) {
      await service.tick(DUE + i * 60_000)
      await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(i))
      state = 'idle'
    }
    await service.tick(DUE + 10 * 60_000)
    await vi.waitFor(() => expect(run(service, s.id).status).toBe('failed'))
    expect(verify).toHaveBeenCalledTimes(MAX_CHECK_FIXES + 1)
    expect(run(service, s.id).error).toContain('Check `pnpm test` exited with code 1 after 2 fixes.')
    expect(run(service, s.id).error).toContain('expected 2, got 3')
    expect(submit).toHaveBeenCalledTimes(MAX_CHECK_FIXES)
  })

  it('waits for approval as needs input, and goes on once the person approves', async () => {
    const service = new ScheduleService(db, ws, agents, () => {})
    const s = await started(service, [
      { kind: 'approve', question: 'Open the pull request?' },
      { kind: 'ask', prompt: 'Open the pull request' },
    ])
    await service.tick(DUE + 60_000)
    expect(ask).toHaveBeenCalledWith('session', run(service, s.id).id, 'Nightly', 'Open the pull request?')
    expect(run(service, s.id)).toMatchObject({ status: 'needs-input', step: { at: 2, count: 3, kind: 'approve' } })
    await service.tick(DUE + 120_000)
    expect(submit).not.toHaveBeenCalled()
    answer = { outcome: 'answered', answers: { approve: 'Approve' } }
    await service.tick(DUE + 180_000)
    expect(sent()).toEqual(['Open the pull request'])
    expect(run(service, s.id).status).toBe('running')
  })

  it('ends the run as cancelled when the person declines or dismisses the approval', async () => {
    const declines: (typeof answer)[] = [
      { outcome: 'answered', answers: { approve: 'Decline' } },
      { outcome: 'dismissed', answers: {} },
    ]
    for (const given of declines) {
      const service = new ScheduleService(db, ws, agents, () => {})
      answer = { answers: {} }
      const s = await started(service, [
        { kind: 'approve', question: 'Open the pull request?' },
        { kind: 'ask', prompt: 'Open the pull request' },
      ])
      await service.tick(DUE + 60_000)
      answer = given
      await service.tick(DUE + 120_000)
      expect(run(service, s.id)).toMatchObject({ status: 'cancelled', error: 'Declined at step 2.' })
      expect(submit).not.toHaveBeenCalled()
      service.delete(s.id)
    }
  })

  describe('after a restart', () => {
    it('keeps waiting for an approval and goes on once it is answered', async () => {
      const before = new ScheduleService(db, ws, agents, () => {})
      const s = await started(before, [
        { kind: 'approve', question: 'Open the pull request?' },
        { kind: 'ask', prompt: 'Open the pull request' },
      ])
      await before.tick(DUE + 60_000)
      await before.stop()
      state = 'restored'
      const after = new ScheduleService(db, ws, agents, () => {})
      after.recover()
      expect(run(after, s.id).status).toBe('needs-input')
      answer = { outcome: 'answered', answers: { approve: 'Approve' } }
      await after.tick(DUE + 120_000)
      expect(sent()).toEqual(['Open the pull request'])
      expect(ask).toHaveBeenCalledTimes(1)
    })

    it('goes on to the next step when the turn had ended before the restart', async () => {
      const before = new ScheduleService(db, ws, agents, () => {})
      const s = await started(before, [{ kind: 'ask', prompt: 'Fix the easy ones' }])
      // The prompt's turn ended, and the service stopped before its next tick.
      await before.stop()
      state = 'restored'
      const after = new ScheduleService(db, ws, agents, () => {})
      after.recover()
      expect(run(after, s.id).status).toBe('running')
      await after.tick(DUE + 60_000)
      expect(sent()).toEqual(['Fix the easy ones'])
      state = 'idle'
      await after.tick(DUE + 120_000)
      expect(run(after, s.id).status).toBe('completed')
    })

    it('runs a check cut off by the stop again', async () => {
      const before = new ScheduleService(db, ws, agents, () => {})
      let started_ = () => {}
      const begun = new Promise<void>((resolve) => (started_ = resolve))
      verify.mockImplementationOnce(
        (_cwd: string, _command: string, signal: AbortSignal) =>
          new Promise<VerifyResult>((resolve) => {
            started_()
            signal.addEventListener('abort', () => resolve(fail('killed')))
          }),
      )
      const s = await started(before, [{ kind: 'check', command: 'pnpm test' }])
      await before.tick(DUE + 60_000)
      await begun
      await before.stop()
      expect(submit).not.toHaveBeenCalled()
      const after = new ScheduleService(db, ws, agents, () => {})
      after.recover()
      expect(run(after, s.id).status).toBe('running')
      await after.tick(DUE + 120_000)
      await vi.waitFor(() => expect(run(after, s.id).status).toBe('completed'))
      expect(verify).toHaveBeenCalledTimes(2)
    })

    it('still marks a run without steps interrupted', async () => {
      const before = new ScheduleService(db, ws, agents, () => {})
      const s = await started(before)
      state = 'running'
      const after = new ScheduleService(db, ws, agents, () => {})
      after.recover()
      expect(run(after, s.id).status).toBe('interrupted')
    })
  })
})
