import { describe, expect, it } from 'vitest'
import {
  checkLabel,
  deliveryLines,
  deliveryOutcome,
  deployPhase,
  foldDeliveries,
  stepDuration,
  type DeliveryLine,
} from '../src/chat/deliveryTimeline'
import { shownDone } from '../src/chat/threadDone'
import type { DeliveryEntry } from '../src/ship'
import type { AgentEvent } from '../src/types/agent'

const step = (deliveryId: string, entry: DeliveryEntry): AgentEvent => ({
  kind: 'delivery',
  deliveryId,
  entries: [entry],
})

describe('foldDeliveries', () => {
  it('shows each delivery as one card where it started, holding every later step in order', () => {
    const text: AgentEvent = { kind: 'text', text: 'Done.' }
    const events = [
      step('a', { step: 'requested', by: 'person', at: 1 }),
      step('a', { step: 'queued', position: 2, at: 2 }),
      text,
      step('a', { step: 'merging', at: 3 }),
      step('b', { step: 'queued', position: 1, again: true, at: 4 }),
    ]
    const folded = foldDeliveries(events)
    const first = folded.get(events[0]!)
    expect(first).toMatchObject({ kind: 'delivery', deliveryId: 'a' })
    expect(first!.entries.map((entry) => entry.step)).toEqual(['requested', 'queued', 'merging'])
    expect(folded.get(events[1]!)).toBeNull()
    expect(folded.get(events[3]!)).toBeNull()
    expect(folded.has(text)).toBe(false)
    expect(folded.get(events[4]!)!.entries).toHaveLength(1)
    // The stored event is left as it was, so folding again reads the same.
    expect((events[0] as Extract<AgentEvent, { kind: 'delivery' }>).entries).toHaveLength(1)
  })
})

/** A line as the card reads it: its words, places and state. */
const read = (line: DeliveryLine) => [line.label, line.values, line.state]

describe('deliveryLines', () => {
  it('says who asked, the place in line, and keeps the step under way live with what can be skipped', () => {
    const lines = deliveryLines([
      { step: 'requested', by: 'ramu-chat', at: 1 },
      { step: 'queued', position: 3, at: 2 },
      { step: 'merging', with: ['Header', 'Footer'], at: 3 },
      { step: 'checking', command: 'pnpm test', at: 4 },
    ])
    expect(lines.map(read)).toEqual([
      ['Ramu’s chat asked to deliver', undefined, 'done'],
      ['In line · {0} ahead', { 0: 2 }, 'done'],
      ['Landing with {0} other threads', { 0: 2 }, 'done'],
      ['Running the tests', undefined, 'live'],
    ])
    expect(lines[1]!.ms).toBe(1)
    expect(lines[2]!.detail).toBe('Header\nFooter')
    expect(lines.at(-1)).toMatchObject({ skip: 'checks', output: '$ pnpm test', at: 4 })
    expect(lines.at(-1)!.ms).toBeUndefined()
  })

  it('names a single other thread in the batch in the singular', () => {
    const lines = deliveryLines([{ step: 'merging', with: ['Header'], at: 1 }])
    expect(lines.map(read)).toEqual([['Landing with 1 other thread', { 0: 1 }, 'live']])
  })

  it('links the threads a batch lands with when the host names them', () => {
    const others = [
      { taskId: 't2', title: 'Header' },
      { taskId: 't3', title: 'Footer' },
    ]
    const [line] = deliveryLines([{ step: 'merging', with: ['Header', 'Footer'], others, at: 1 }])
    expect(read(line!)).toEqual(['Landing with {0} other threads', { 0: 2 }, 'live'])
    expect(line!.links).toEqual(others)
    expect(line!.detail).toBeUndefined()
  })

  it('says which thread bisecting blamed and why, on its own card and on the others', () => {
    const thread = { taskId: 't2', title: 'Header' }
    const own = deliveryLines([
      { step: 'bisecting', at: 1 },
      { step: 'blamed', thread, self: true, command: 'pnpm test', at: 2 },
      { step: 'returned', reason: 'checks', command: 'pnpm test', at: 3 },
    ])
    expect(read(own[1]!)).toEqual([
      'Bisecting found this thread makes {0} fail; the others land without it',
      { 0: 'pnpm test' },
      'failed',
    ])
    const other = deliveryLines([
      { step: 'bisecting', at: 1 },
      { step: 'blamed', thread, self: false, command: 'pnpm test', at: 2 },
      { step: 'landed', branch: 'main', commit: 'abcdef123', pushed: true, at: 3 },
    ])
    expect(read(other[1]!)).toEqual([
      'Bisecting blamed {0}: {1} fails with it, so it stays out',
      { 0: 'Header', 1: 'pnpm test' },
      'done',
    ])
    expect(other[1]!.links).toEqual([thread])
  })

  it('reads a check that passed on retry as landed with its flaky tests named, not as a failure', () => {
    const lines = deliveryLines([
      { step: 'checking', command: 'pnpm test', at: 1 },
      { step: 'check', command: 'pnpm test', ok: true, flaky: ['apps/server/test/a.test.ts'], at: 5 },
    ])
    expect(read(lines[0]!)).toEqual(['Passed on retry: 1 flaky test', undefined, 'warning'])
    expect(lines[0]!.detail).toBe('apps/server/test/a.test.ts')
    const two = deliveryLines([{ step: 'check', command: 'pnpm test', ok: true, flaky: ['a', 'b'], at: 1 }])
    expect(read(two[0]!)).toEqual(['Passed on retry: {0} flaky tests', { 0: 2 }, 'warning'])
    const whole = deliveryLines([{ step: 'check', command: 'pnpm test', ok: true, flaky: [], at: 1 }])
    expect(read(whole[0]!)).toEqual(['Passed on retry: a flaky check', undefined, 'warning'])
  })

  it('shows a run the Git host never ran as waiting on its runners, not as failed', () => {
    const lines = deliveryLines([
      { step: 'ci', at: 1 },
      { step: 'ci', url: 'https://ci/run', at: 2 },
      { step: 'ci', outage: { host: 'GitHub', attempt: 1 }, at: 3 },
    ])
    expect(lines).toHaveLength(1)
    expect(read(lines[0]!)).toEqual(['Waiting for {0} runners', { 0: 'GitHub' }, 'live'])
    expect(lines[0]).toMatchObject({ url: 'https://ci/run', skip: 'ci' })
    expect(deliveryOutcome([{ step: 'ci', outage: { host: 'GitHub', attempt: 1 }, at: 1 }])).toBe('running')
  })

  it('follows CI on main after a CI-first landing as one line that ends passed or failed', () => {
    const landed: DeliveryEntry = {
      step: 'landed',
      branch: 'main',
      commit: 'abcdef123',
      pushed: true,
      ciAfter: true,
      at: 1,
    }
    const running = deliveryLines([landed, { step: 'main-ci', state: 'running', url: 'https://ci/1', at: 2 }])
    expect(running[0]!.detail).toContain('CI runs the full suite on main now')
    expect(read(running.at(-1)!)).toEqual(['CI is running the full suite on main', undefined, 'live'])
    const failed = deliveryLines([
      landed,
      { step: 'main-ci', state: 'running', url: 'https://ci/1', at: 2 },
      { step: 'done', at: 3 },
      { step: 'main-ci', state: 'failed', command: 'Check (macos-15)', at: 4 },
    ])
    expect(failed.map((line) => line.step)).toEqual(['landed', 'done', 'main-ci'])
    expect(read(failed.at(-1)!)).toEqual(['CI failed on main: {0}', { 0: 'Check (macos-15)' }, 'failed'])
    expect(failed.at(-1)!.url).toBe('https://ci/1')
    expect(deliveryOutcome([landed, { step: 'main-ci', state: 'failed', at: 2 }])).toBe('landed')
    const passed = deliveryLines([landed, { step: 'main-ci', state: 'passed', at: 2 }])
    expect(read(passed.at(-1)!)).toEqual(['CI passed on main', undefined, 'done'])
  })

  it('shows a pending step right after the person asks, so the card never stops at their click', () => {
    const lines = deliveryLines([{ step: 'requested', by: 'person', at: 1 }])
    expect(lines.map(read)).toEqual([
      ['You asked to deliver', undefined, 'done'],
      ['Joining the line', undefined, 'live'],
    ])
    expect(deliveryOutcome([{ step: 'requested', by: 'person', at: 1 }])).toBe('running')
  })

  it('reads a check as its result in plain words with how long it took, the raw command kept in its output', () => {
    const entries: DeliveryEntry[] = [
      { step: 'requested', by: 'auto', at: 1 },
      { step: 'merging', at: 2_000 },
      { step: 'checking', command: 'pnpm install --frozen-lockfile && pnpm test', at: 4_000 },
      { step: 'check', command: 'pnpm install --frozen-lockfile && pnpm test', ok: true, at: 64_000 },
      { step: 'landing', at: 65_000 },
      { step: 'landed', branch: 'main', commit: '8ecc67fc1bb6', pushed: true, at: 66_000 },
      { step: 'done', at: 67_000 },
    ]
    expect(deliveryOutcome(entries)).toBe('landed')
    const lines = deliveryLines(entries)
    expect(lines.map(read)).toEqual([
      ['Goal verified, so Ramu is delivering', undefined, 'done'],
      ['Merged main into the branch', undefined, 'done'],
      ['Installed dependencies and ran checks', undefined, 'done'],
      ['Landed on {0} as {1}, pushed', { 0: 'main', 1: '8ecc67f' }, 'done'],
      ['Moved to Done', undefined, 'done'],
    ])
    expect(lines[1]!.ms).toBe(2_000)
    expect(lines[2]).toMatchObject({ ms: 60_000, output: '$ pnpm install --frozen-lockfile && pnpm test' })
    expect(stepDuration(lines[2]!.ms!)).toBe('1m')
  })

  it('names single checks by what they do', () => {
    expect(checkLabel('pnpm typecheck', 'done')).toBe('Type-checked')
    expect(checkLabel('pnpm build', 'failed')).toBe('Build failed')
    expect(checkLabel('cargo clippy', 'live')).toBe('Linting')
    expect(checkLabel('./run-everything.sh', 'done')).toBe('Checks passed')
    expect(checkLabel('pnpm lint && pnpm test', 'done')).toBe('Checks passed')
  })

  it('shows a failing check with its log and a hand-back with the conflicted files, and nothing live after', () => {
    const failed: DeliveryEntry[] = [
      { step: 'checking', command: 'pnpm test', at: 1 },
      { step: 'check', command: 'pnpm test', ok: false, output: 'FAIL a.test.ts', at: 2 },
      { step: 'returned', reason: 'checks', command: 'pnpm test', at: 3 },
    ]
    expect(deliveryOutcome(failed)).toBe('returned')
    const lines = deliveryLines(failed)
    expect(lines.map(read)).toEqual([
      ['Tests failed', undefined, 'failed'],
      ['Checks failed, handed back to the thread', undefined, 'failed'],
    ])
    expect(lines[0]!.output).toBe('$ pnpm test\nFAIL a.test.ts')
    const conflict: DeliveryEntry[] = [
      { step: 'merging', at: 1 },
      { step: 'returned', reason: 'conflict', files: ['a.ts', 'b.ts'], at: 2 },
    ]
    expect(deliveryLines(conflict).at(-1)).toMatchObject({
      label: 'Conflicts with main, handed back to the thread',
      state: 'failed',
      detail: 'a.ts\nb.ts',
    })
    expect(deliveryLines(conflict)[0]!.state).toBe('done')
    expect(deliveryOutcome([{ step: 'blocked', reason: 'main moved', at: 1 }])).toBe('blocked')
  })

  it('keeps one line for the wait for CI with its run, offers to skip it, and reads a skip as a risk taken', () => {
    const waiting: DeliveryEntry[] = [
      { step: 'merging', at: 1 },
      { step: 'ci', at: 2 },
      { step: 'ci', url: 'https://ci.example/run/1', at: 3 },
    ]
    expect(deliveryLines(waiting).map(read).at(-1)).toEqual(['Waiting for CI', undefined, 'live'])
    expect(deliveryLines(waiting).at(-1)).toMatchObject({ skip: 'ci', url: 'https://ci.example/run/1', at: 2 })
    const skipped: DeliveryEntry[] = [
      ...waiting,
      { step: 'skipped', skip: 'ci', at: 4 },
      { step: 'landing', at: 5 },
      { step: 'landed', branch: 'main', commit: 'abcdef1', pushed: true, skipped: ['ci'], at: 6 },
    ]
    expect(deliveryLines(skipped).map(read).slice(1)).toEqual([
      ['Did not wait for CI', undefined, 'warning'],
      ['You chose to land without waiting for CI', undefined, 'warning'],
      ['Landed on {0} as {1}, pushed', { 0: 'main', 1: 'abcdef1' }, 'warning'],
    ])
    expect(deliveryLines(skipped).at(-1)!.detail).toBe('Landed without waiting for CI, as you chose.')
    // A skip noted while CI is still the step under way leaves it live.
    expect(deliveryLines([...waiting, { step: 'skipped', skip: 'ci', at: 4 }]).map(read)[1]).toEqual([
      'Waiting for CI',
      undefined,
      'live',
    ])
  })

  it('reads a failure waiting for the person, and the agent fixing it, in the same card', () => {
    const failed: DeliveryEntry[] = [
      { step: 'checking', command: 'pnpm test', at: 1 },
      { step: 'check', command: 'pnpm test', ok: false, output: 'FAIL', at: 2 },
      { step: 'returned', reason: 'checks', command: 'pnpm test', waiting: true, at: 3 },
    ]
    expect(deliveryOutcome(failed)).toBe('failed')
    expect(deliveryLines(failed).map(read).at(-1)).toEqual(['Checks failed', undefined, 'failed'])
    const fixing: DeliveryEntry[] = [...failed, { step: 'fixing', at: 4 }]
    expect(deliveryOutcome(fixing)).toBe('running')
    expect(deliveryLines(fixing).map(read).at(-1)).toEqual([
      'The agent is fixing it, then it rejoins the line',
      undefined,
      'live',
    ])
    expect(deliveryLines([...fixing, { step: 'queued', position: 1, again: true, at: 9 }]).at(-2)).toMatchObject({
      label: 'The agent fixed it',
      ms: 5,
    })
  })

  it('does not read checks the person stopped as having run', () => {
    const lines = deliveryLines([
      { step: 'checking', command: 'pnpm test', at: 1 },
      { step: 'stopped', at: 5 },
    ])
    expect(lines.map(read)).toEqual([
      ['Stopped the checks', undefined, 'done'],
      ['You stopped it; the branch and its commits are as they were', undefined, 'done'],
    ])
  })

  it('reads a stop, a retry in the same card, a move in line and a revert', () => {
    const stopped: DeliveryEntry[] = [
      { step: 'requested', by: 'person', at: 1 },
      { step: 'queued', position: 2, at: 2 },
      { step: 'moved', position: 1, at: 3 },
      { step: 'stopped', at: 4 },
    ]
    expect(deliveryOutcome(stopped)).toBe('stopped')
    expect(deliveryLines(stopped).map(read).slice(2)).toEqual([
      ['You moved it to the front of the line', undefined, 'done'],
      ['You stopped it; the branch and its commits are as they were', undefined, 'done'],
    ])
    const again: DeliveryEntry[] = [...stopped, { step: 'retried', at: 5 }]
    expect(deliveryOutcome(again)).toBe('running')
    expect(deliveryLines(again).map(read).at(-1)).toEqual(['Joining the line', undefined, 'live'])
    const reverted: DeliveryEntry[] = [
      { step: 'landed', branch: 'main', commit: 'abc1234', pushed: false, at: 1 },
      { step: 'reverting', at: 2 },
    ]
    expect(deliveryLines(reverted).map(read).at(-1)).toEqual(['Reverting the landing', undefined, 'live'])
    const done = [...reverted, { step: 'reverted', branch: 'main', commit: 'def5678', pushed: true, at: 3 } as const]
    expect(deliveryOutcome(done)).toBe('reverted')
    expect(deliveryLines(done).map(read).at(-1)).toEqual([
      'Reverted on {0} as {1}, pushed',
      { 0: 'main', 1: 'def5678' },
      'done',
    ])
  })
})

describe('shownDone', () => {
  it('keeps a thread that is still delivering out of Done, even when it was marked done', () => {
    expect(shownDone({ doneAt: 5 })).toBe(true)
    expect(shownDone({ doneAt: 5, delivery: null })).toBe(true)
    expect(shownDone({ doneAt: 5, delivery: { position: 1, state: 'landing', step: 'checking' } })).toBe(false)
    expect(shownDone({ doneAt: 5, delivery: { position: 2, state: 'queued' } })).toBe(false)
    expect(shownDone({ doneAt: null })).toBe(false)
  })
})

describe('the pre-land review and kept translations on the card', () => {
  const review = (state: 'running' | 'passed' | 'blocked' | 'failed', at: number, more = {}): DeliveryEntry => ({
    step: 'review',
    state,
    at,
    ...more,
  })

  it('keeps the review as one line where it started, live beside the checks, then how it ended with its cost', () => {
    const running = deliveryLines([
      { step: 'merging', at: 1 },
      review('running', 2),
      { step: 'checking', command: 'pnpm check', at: 3 },
    ])
    expect(running.map((line) => [line.step, line.state])).toEqual([
      ['merging', 'done'],
      ['review', 'live'],
      ['checking', 'live'],
    ])
    const ended = deliveryLines([
      { step: 'merging', at: 1 },
      review('running', 2),
      { step: 'checking', command: 'pnpm check', at: 3 },
      { step: 'check', command: 'pnpm check', ok: true, at: 9 },
      review('passed', 10, {
        review: {
          findings: [{ severity: 'note', kind: 'tests', file: 'a.ts', text: 'No test for the empty case' }],
          costUsd: 0.031,
        },
      }),
    ])
    const line = ended.find((entry) => entry.step === 'review')!
    expect(ended.indexOf(line)).toBe(1)
    expect(line).toMatchObject({ label: 'Review passed with 1 note', state: 'done', cost: '$0.03', at: 2 })
    expect(line.detail).toBe('a.ts: No test for the empty case')
  })

  it('reads a blocking review as failed, and its hand-back as the review’s', () => {
    const lines = deliveryLines([
      review('blocked', 1, {
        review: {
          findings: [
            { severity: 'blocking', kind: 'security', text: 'Token logged' },
            { severity: 'blocking', kind: 'regression', text: 'Export removed' },
          ],
        },
      }),
      { step: 'returned', reason: 'checks', command: 'Pre-land review', at: 2 },
    ])
    expect(lines.map((line) => [line.label, line.state])).toEqual([
      ['Review found {0} blocking problems', 'failed'],
      ['The review blocked it, handed back to the thread', 'failed'],
    ])
  })

  it('says how many keys kept main’s translation after the landing', () => {
    const lines = deliveryLines([
      { step: 'landed', branch: 'main', commit: 'abcdef1', pushed: true, keptMain: 3, at: 1 },
    ])
    expect(lines.at(-1)).toMatchObject({ label: 'Kept main’s translation for {0} keys', values: { 0: 3 } })
  })
})

describe('a delivery through the merge queue', () => {
  const url = 'https://github.com/o/r/pull/7'
  const queued = (more: Partial<Extract<DeliveryEntry, { step: 'merge-queue' }>>, at: number): DeliveryEntry => ({
    step: 'merge-queue',
    state: 'queued',
    url,
    number: 7,
    ...more,
    at,
  })

  it('reads as one line in place, with its position and a link to the pull request', () => {
    const lines = deliveryLines([
      { step: 'requested', by: 'person', at: 1 },
      queued({}, 2),
      queued({ state: 'checking', position: 3 }, 3),
    ])
    expect(lines.at(-1)).toMatchObject({
      label: 'In merge queue · position {0}',
      values: { 0: 3 },
      state: 'live',
      url,
      urlLabel: 'Pull request',
      at: 2,
    })
    expect(lines.filter((line) => line.step === 'merge-queue')).toHaveLength(1)
    expect(deliveryOutcome([queued({}, 2)])).toBe('running')
  })

  it('says the queue merged it, and a drop goes back with its reason', () => {
    const merged = deliveryLines([
      queued({ position: 1 }, 1),
      { step: 'landed', branch: 'main', commit: 'feed1234567', pushed: true, queue: { url, number: 7 }, at: 2 },
    ])
    expect(merged.map((line) => line.label)).toEqual([
      'Went through the merge queue as #{0}',
      'Merged by the queue into {0} as {1}',
    ])
    expect(merged.at(-1)).toMatchObject({ values: { 0: 'main', 1: 'feed123' }, url })
    const dropped = deliveryLines([
      queued({}, 1),
      queued({ state: 'dropped', reason: 'The required checks failed.' }, 2),
      { step: 'returned', reason: 'checks', command: 'CI: merge queue', at: 3 },
    ])
    expect(dropped[0]).toMatchObject({
      label: 'Removed from the merge queue',
      state: 'failed',
      detail: 'The required checks failed.',
    })
  })
})

describe('deploy stages after landing', () => {
  const landed: DeliveryEntry[] = [
    { step: 'requested', by: 'person', at: 1 },
    { step: 'landed', branch: 'main', commit: 'abc1234', pushed: true, at: 2 },
  ]
  const deploy = (stage: number, env: string, state: string, at: number, extra: object = {}): DeliveryEntry =>
    ({ step: 'deploy', stage, target: 'vercel', label: 'Vercel', env, state, at, ...extra }) as DeliveryEntry

  it('reads each stage as one line with its newest state, and the card keeps its landed outcome', () => {
    const entries = [
      ...landed,
      deploy(0, 'preview', 'waiting', 3),
      deploy(1, 'production', 'waiting', 3),
      deploy(0, 'preview', 'deploying', 4),
      deploy(0, 'preview', 'live', 9, { url: 'https://preview.example.com' }),
      deploy(1, 'production', 'approval', 10),
    ]
    expect(deliveryOutcome(entries)).toBe('landed')
    const lines = deliveryLines(entries).filter((line) => line.deploy)
    expect(lines.map((line) => [line.label, line.deploy!.state])).toEqual([
      ['Live on {0}', 'live'],
      ['Ready to deploy to {0} on {1}', 'approval'],
    ])
    expect(lines[0]!.url).toBe('https://preview.example.com')
    expect(deployPhase(entries)).toBe('approval')
  })

  it('names the card by where its stages stand: deploying, live, or failed', () => {
    expect(deployPhase(landed)).toBeNull()
    expect(deployPhase([...landed, deploy(0, 'production', 'deploying', 3)])).toBe('deploying')
    expect(deployPhase([...landed, deploy(0, 'production', 'deploying', 3), deploy(0, 'production', 'live', 4)])).toBe(
      'live',
    )
    const failed = [...landed, deploy(0, 'production', 'failed', 4, { error: 'Build failed' })]
    expect(deployPhase(failed)).toBe('failed')
    expect(deliveryLines(failed).find((line) => line.deploy)?.state).toBe('failed')
  })
})
