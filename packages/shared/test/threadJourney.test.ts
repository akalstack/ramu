import { describe, expect, it } from 'vitest'
import { threadJourney, type JourneyInput } from '../src/chat/threadJourney'
import type { ThreadLifecycle } from '../src/chat/threadLifecycle'

const journey = (lifecycle: ThreadLifecycle, more: Partial<JourneyInput> = {}) =>
  threadJourney({ lifecycle, hasChanges: true, ...more })
const states = (input: ReturnType<typeof threadJourney>) => input?.steps.map((step) => `${step.id}:${step.state}`)

describe('threadJourney', () => {
  it('follows a project that lands on main: work, verified, the Deliver line, then main', () => {
    const path = journey({ state: 'running' }, { finishLine: 'main', autoShip: false })
    expect(path?.route).toBe('main')
    expect(states(path)).toEqual(['work:current', 'verify:todo', 'deliver:todo', 'land:todo'])
    expect(path?.rule?.label).toBe('Nothing leaves this thread until you press Deliver.')
  })

  it('folds an active goal into the work step and a goal being checked into the verified step', () => {
    expect(journey({ state: 'running', goal: 'active' })?.steps[0]?.label).toBe('Work toward goal')
    const verifying = journey({ state: 'running', goal: 'verifying' }, { finishLine: 'main' })
    expect(states(verifying)?.slice(0, 2)).toEqual(['work:done', 'verify:current'])
    expect(verifying?.steps[1]?.note?.label).toBe('Verifying goal')
  })

  it('waits at Deliver once verified, saying who delivers it', () => {
    const path = journey(
      { state: 'verified', verified: { checks: ['pnpm test'] } },
      { finishLine: 'main', autoShip: true },
    )
    expect(states(path)).toEqual(['work:done', 'verify:done', 'deliver:current', 'land:todo'])
    expect(path?.steps[1]?.note).toEqual({ label: 'Checks passed: {0}', values: { 0: 'pnpm test' } })
    expect(path?.steps[2]?.note?.label).toBe('Ramu delivers it by itself')
  })

  it('says how many threads are ahead in the line, and what the landing does with its batch', () => {
    const waiting = { state: 'waiting', waiting: { on: 'delivery', position: 3 } } as const
    const queued = journey(waiting, { place: { position: 3, state: 'queued' } })
    expect(queued?.steps[2]).toMatchObject({
      state: 'current',
      note: { label: 'In line · {0} ahead', values: { 0: 2 } },
    })

    const landing = journey(
      { state: 'waiting', waiting: { on: 'delivery', position: 1, step: 'checking' } },
      {
        place: { position: 1, state: 'landing', step: 'checking' },
        entries: [
          { step: 'queued', position: 1, at: 1 },
          { step: 'merging', with: ['a', 'b', 'c'], at: 2 },
          { step: 'checking', command: 'pnpm test', at: 3 },
        ],
      },
    )
    expect(landing?.steps[2]).toMatchObject({
      state: 'current',
      note: { label: 'Running {0}', values: { 0: 'pnpm test' } },
      detail: { label: 'Landing with {0} other threads', values: { 0: 3 } },
    })
    // Delivered without checks Ramu saw pass: verified was passed by, not reached.
    expect(landing?.steps[1]?.state).toBe('skipped')
  })

  it('marks a delivery that came back, with the conflict, while the thread fixes it', () => {
    const path = journey(
      { state: 'running' },
      {
        finishLine: 'main',
        returned: { reason: 'conflict', repo: 'ramu', files: ['a.ts'], owner: { taskId: 't', title: 'Other' }, at: 1 },
      },
    )
    expect(states(path)).toEqual(['work:current', 'verify:todo', 'deliver:failed', 'land:todo'])
    expect(path?.steps[2]?.note).toEqual({ label: 'Came back: conflicts with "{0}"', values: { 0: 'Other' } })
    expect(path?.steps[2]?.detail?.values).toEqual({ 0: 'ramu', 1: 'a.ts' })
  })

  it('ends on the landed commit once delivered, with no rule left to say', () => {
    const path = journey(
      { state: 'delivered', delivered: { via: 'merged', branch: 'main', commit: 'abcdef1234' } },
      { finishLine: 'main', autoShip: true },
    )
    expect(states(path)).toEqual(['work:done', 'verify:skipped', 'deliver:done', 'land:done'])
    expect(path?.steps[3]).toMatchObject({ label: 'Landed on {0} as {1}', values: { 0: 'main', 1: 'abcdef1' } })
    expect(path?.rule).toBeUndefined()
  })

  it('reads a pull request the person merges as done once open, and one Ramu merges as waiting to merge', () => {
    const open = { state: 'delivered', delivered: { via: 'pull-request', url: 'https://x/pr/7', number: 7 } } as const
    const mine = journey(open, { finishLine: 'pull-request' })
    expect(mine?.route).toBe('pull-request')
    expect(states(mine)).toEqual(['work:done', 'verify:skipped', 'deliver:done'])
    expect(mine?.steps[2]).toMatchObject({ label: 'Pull request #{0}', url: 'https://x/pr/7' })

    const merges = journey(open, { finishLine: 'merged' })
    expect(states(merges)).toEqual(['work:done', 'verify:skipped', 'deliver:done', 'land:current'])
  })

  it('shows no path for a thread with nothing to deliver or nothing sent yet', () => {
    expect(threadJourney({ lifecycle: { state: 'running' }, hasChanges: false })).toBeNull()
    expect(journey({ state: 'queued' })).toBeNull()
    expect(journey({ state: 'archived' })).toBeNull()
  })

  it('marks a failed run on the work step', () => {
    expect(journey({ state: 'running', outcome: 'failed' })?.steps[0]?.state).toBe('failed')
  })
})
