import { describe, expect, it } from 'vitest'
import { deliveryAttempts } from '../src/chat/deliveryAttempts'
import {
  commandName,
  deliveryFailure,
  deliveryLines,
  deliveryPhases,
  landedSummary,
  type DeliveryLine,
} from '../src/chat/deliveryTimeline'
import type { DeliveryEntry } from '../src/ship'

/** What a person reads on a line: its label with places filled, and what sets it apart. */
const shown = (line: DeliveryLine) =>
  [
    Object.entries(line.values ?? {}).reduce(
      (text, [key, value]) => text.replace(`{${key}}`, String(value)),
      line.label,
    ),
    line.qualifier,
  ]
    .filter(Boolean)
    .join(' · ')

const INSTALL = 'pnpm install --frozen-lockfile --prefer-offline'
const GENERATE = `${INSTALL} && pnpm --filter @ramu/shared rpc-results`
const QUICK = 'node scripts/check-keyed.mjs && pnpm --filter "{apps/**}[origin/main]" typecheck'
const RELATED = 'pnpm exec vitest run --changed abc1234 --passWithNoTests'

/** A delivery that ran CI first, as this repository's lander runs it, through landing and CI on main. */
const delivered: DeliveryEntry[] = [
  { step: 'requested', by: 'person', at: 0 },
  { step: 'queued', position: 1, at: 1_000 },
  { step: 'merging', at: 2_000 },
  { step: 'checking', command: GENERATE, name: { role: 'generated' }, at: 3_000 },
  { step: 'check', command: GENERATE, ok: true, name: { role: 'generated' }, at: 20_000 },
  { step: 'checking', command: INSTALL, name: { role: 'install' }, at: 20_000 },
  { step: 'check', command: INSTALL, ok: true, name: { role: 'install' }, at: 30_000 },
  { step: 'checking', command: QUICK, name: { role: 'quick' }, at: 30_000 },
  { step: 'check', command: QUICK, ok: true, name: { role: 'quick' }, at: 90_000 },
  { step: 'checking', command: RELATED, name: { role: 'related', files: 4, dir: 'apps/web' }, at: 90_000 },
  { step: 'check', command: RELATED, ok: true, name: { role: 'related', files: 4, dir: 'apps/web' }, at: 120_000 },
  { step: 'checking', command: RELATED, name: { role: 'related', files: 2, dir: 'packages/shared' }, at: 120_000 },
  {
    step: 'check',
    command: RELATED,
    ok: true,
    name: { role: 'related', files: 2, dir: 'packages/shared' },
    at: 150_000,
  },
  { step: 'landing', at: 150_000 },
  { step: 'landed', branch: 'main', commit: '5012a8de2abc', pushed: true, ciAfter: true, at: 192_000 },
  { step: 'main-ci', state: 'running', url: 'https://ci.example/1', at: 193_000 },
  { step: 'done', at: 194_000 },
]

describe('check names', () => {
  it('names each step by what it is, not by the kind of command', () => {
    const labels = deliveryLines(delivered).map(shown)
    expect(labels).toEqual([
      'You asked to deliver',
      'In line · next',
      'Merged main into the branch',
      'Rebuilt generated files',
      'Installed dependencies',
      'Quick check',
      'Tests for what changed in apps/web (4 files)',
      'Tests for what changed in packages/shared (2 files)',
      'Landed on main as 5012a8d, pushed',
      'Moved to Done',
      'CI is running the full suite on main',
    ])
  })

  it('reads a suite command by its label, else its script, else as the full suite', () => {
    const lines = deliveryLines([
      { step: 'check', command: 'pnpm check', ok: true, name: { role: 'suite' }, at: 1 },
      { step: 'check', command: 'pnpm test:desktop-smoke', ok: true, name: { role: 'suite' }, at: 2 },
      { step: 'check', command: 'make e2e', ok: false, name: { role: 'suite', label: 'End-to-end tests' }, at: 3 },
    ])
    expect(lines.map(shown)).toEqual(['Full test suite', 'Desktop smoke test', 'End-to-end tests failed'])
  })

  it('reads script names a person would say', () => {
    expect(commandName('pnpm test:desktop-smoke')).toBe('Desktop smoke test')
    expect(commandName('pnpm --filter @ramu/web lint:css')).toBe('Lint css')
    expect(commandName('npm run check')).toBeNull()
    expect(commandName(`${INSTALL} && pnpm test`)).toBeNull()
    expect(commandName('./scripts/smoke.sh')).toBe('Smoke')
  })

  it('never shows two lines alike in one try, even for steps from an older host without names', () => {
    // An older host noted no names: these read "Ran the tests" twice and "Checks passed" twice from the command alone.
    const lines = deliveryLines([
      { step: 'check', command: 'pnpm test:desktop-smoke', ok: true, at: 1 },
      { step: 'check', command: 'pnpm exec vitest run --changed abc', ok: true, at: 2 },
      { step: 'check', command: 'pnpm check', ok: true, at: 3 },
      { step: 'check', command: './verify.sh', ok: true, at: 4 },
      { step: 'check', command: './verify.sh', ok: true, at: 5 },
    ])
    const labels = lines.map(shown)
    expect(new Set(labels).size).toBe(labels.length)
    expect(labels[0]).toBe('Ran the tests')
    expect(labels[1]).toContain('Ran the tests · ')
  })

  it('keeps every try free of repeats in a delivery that went back and came again', () => {
    const again: DeliveryEntry[] = [
      ...delivered.slice(0, 9),
      { step: 'returned', reason: 'checks', at: 95_000 },
      { step: 'retried', at: 100_000, newTry: { threads: [{ taskId: 't', title: 'Card' }] } },
      ...delivered.slice(1),
    ]
    for (const attempt of deliveryAttempts(again)) {
      const labels = attempt.lines.map(shown)
      expect(new Set(labels).size).toBe(labels.length)
    }
  })
})

describe('deliveryPhases', () => {
  it('groups steps into queue, merge main, checks, land and after landing, each with how long it took', () => {
    const phases = deliveryPhases(deliveryLines(delivered))
    expect(phases.map((phase) => [phase.key, phase.lines.length, phase.state])).toEqual([
      ['queue', 2, 'done'],
      ['merge', 2, 'done'],
      ['checks', 4, 'done'],
      ['land', 1, 'done'],
      ['after', 2, 'live'],
    ])
    const checks = phases.find((phase) => phase.key === 'checks')!
    expect(checks.end! - checks.at).toBe(130_000)
    // The note that CI runs the full suite on main reads in the phase after landing, not under the landing.
    expect(phases.at(-1)!.notes).toEqual([
      'Only the quick check and the tests for what changed ran first; CI runs the full suite on main now.',
    ])
    expect(phases.find((phase) => phase.key === 'land')!.lines[0]!.detail).toBeUndefined()
  })

  it('keeps the live phase open and marks the failed one', () => {
    const running = deliveryPhases(deliveryLines(delivered.slice(0, 8)))
    expect(running.at(-1)).toMatchObject({ key: 'checks', state: 'live' })
    expect(running.at(-1)!.end).toBeUndefined()
    const failed = deliveryPhases(
      deliveryLines([
        ...delivered.slice(0, 8),
        { step: 'check', command: QUICK, ok: false, output: 'boom', name: { role: 'quick' }, at: 50_000 },
        { step: 'returned', reason: 'checks', waiting: true, at: 50_001 },
      ]),
    )
    expect(failed.at(-1)).toMatchObject({ key: 'checks', state: 'failed' })
  })

  it('puts a conflict with main in the merge phase', () => {
    const phases = deliveryPhases(
      deliveryLines([
        { step: 'requested', by: 'person', at: 0 },
        { step: 'merging', at: 1 },
        { step: 'returned', reason: 'conflict', files: ['a.ts'], waiting: true, at: 2 },
      ]),
    )
    expect(phases.map((phase) => [phase.key, phase.state])).toEqual([
      ['queue', 'done'],
      ['merge', 'failed'],
    ])
  })
})

describe('landedSummary', () => {
  it('collapses a delivered card to where it landed, how long it took and how CI on main stands', () => {
    expect(landedSummary(delivered)).toEqual({
      label: 'Landed on {0} as {1}',
      values: { 0: 'main', 1: '5012a8d' },
      ms: 192_000,
      after: { label: 'CI running' },
      failed: false,
    })
    const failing = landedSummary([...delivered, { step: 'main-ci', state: 'failed', at: 300_000 }])
    expect(failing).toMatchObject({ after: { label: 'CI failed' }, failed: true })
  })

  it('has nothing to collapse to before landing or once reverted', () => {
    expect(landedSummary(delivered.slice(0, 8))).toBeNull()
    expect(
      landedSummary([
        ...delivered,
        { step: 'reverted', branch: 'main', commit: 'ffff000', pushed: false, at: 400_000 },
      ]),
    ).toBeNull()
  })
})

describe('deliveryFailure', () => {
  it('names the failing step, the end of its log and the files it mentions', () => {
    const failure = deliveryFailure(
      deliveryLines([
        { step: 'requested', by: 'person', at: 0 },
        {
          step: 'check',
          command: QUICK,
          ok: false,
          name: { role: 'quick' },
          output: [
            'src/views/Card.tsx(12,3): error TS2322: Type string is not assignable',
            'packages/shared/src/ship.ts:40:1 - error',
            'Done',
          ].join('\n'),
          at: 1,
        },
        { step: 'returned', reason: 'checks', waiting: true, at: 2 },
      ]),
    )
    expect(failure?.line.label).toBe('Quick check failed')
    expect(failure?.files).toEqual(['src/views/Card.tsx', 'packages/shared/src/ship.ts'])
    expect(failure?.excerpt?.split('\n')).toHaveLength(3)
  })

  it('lists a conflict’s files from the step that names them', () => {
    const failure = deliveryFailure(
      deliveryLines([{ step: 'returned', reason: 'conflict', files: ['a.ts', 'b/c.ts'], waiting: true, at: 1 }]),
    )
    expect(failure).toMatchObject({ files: ['a.ts', 'b/c.ts'] })
    expect(failure?.excerpt).toBeUndefined()
  })
})
