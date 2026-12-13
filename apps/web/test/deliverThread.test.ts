import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeliveryEntry } from '@ramu/shared/ship'
import type { Task } from '@ramu/shared/types'
import { DeliveryCardView } from '../src/views/agent/components/DeliveryCard'
import { DeliverFooter } from '../src/views/agent/components/DeliverFooter'
import {
  clearDeliveryError,
  deliverThread,
  settlePendingDelivery,
  usePendingDelivery,
  type PendingDelivery,
} from '../src/workspace/deliverThread'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (value: string, args: Record<string, unknown> = {}) =>
    value.replace(/\{(\w+)\}/g, (_, key: string) => {
      const found = args[key]
      return typeof found === 'object' && found && 'ordinal' in found ? `#${String(found.ordinal)}` : String(found)
    }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/workspace/workspace', () => ({ useHostTask: () => undefined, useWorkspace: () => ({ tasks: [] }) }))
vi.mock('../src/navigation/openThread', () => ({ openThread: vi.fn() }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
const project = vi.hoisted(() => ({ status: { deliverMode: 'push' } as Record<string, unknown> }))
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQuery: () => ({ data: project.status }),
  useQueryClient: () => ({ setQueryData: vi.fn() }),
}))

/** What the pending store holds for a thread now, read the way a component reads it. */
function pendingOf(taskId: string): PendingDelivery | undefined {
  let seen: PendingDelivery | undefined
  renderToStaticMarkup(
    createElement(() => {
      seen = usePendingDelivery(taskId)
      return null
    }),
  )
  return seen
}

const task = (more: Partial<Task> = {}) =>
  ({ id: 'task', projectId: 'project', title: 'Cart totals', delivery: null, ...more }) as Task

afterEach(() => {
  settlePendingDelivery('task')
  clearDeliveryError('task')
})

describe('pressing Deliver', () => {
  it('shows the thread as delivering before the host answers, and hands over to the host’s card', async () => {
    let answer!: (value: unknown) => void
    const invoke = vi.fn(() => new Promise((resolve) => (answer = resolve)))
    const call = deliverThread(invoke as never, 'task')
    expect(pendingOf('task')).toMatchObject({ taskId: 'task' })
    expect(invoke).toHaveBeenCalledWith('threads.deliver', 'task', undefined)
    answer({ mode: 'merge', place: { position: 1, state: 'queued' }, deliveryId: 'd1' })
    await call
    expect(pendingOf('task')).toMatchObject({ deliveryId: 'd1' })
    settlePendingDelivery('task')
    expect(pendingOf('task')).toBeUndefined()
  })

  it('takes the delivering state back with the host’s reason when it refuses', async () => {
    const invoke = vi.fn(async () => {
      throw new Error('The thread is still working.')
    })
    await expect(deliverThread(invoke as never, 'task', 'push')).rejects.toThrow('still working')
    expect(pendingOf('task')).toMatchObject({ error: 'The thread is still working.' })
    // An error stays until the person dismisses it or tries again; settling does not hide it.
    settlePendingDelivery('task')
    expect(pendingOf('task')?.error).toBeDefined()
  })

  it('leaves a pull request to the thread’s own turn: no pending card', async () => {
    const invoke = vi.fn(async () => ({ mode: 'pr', place: null }))
    await deliverThread(invoke as never, 'task')
    expect(pendingOf('task')).toBeUndefined()
  })
})

describe('the Ready to deliver card', () => {
  it('summarises the work and offers the project’s way to deliver with the others in its menu', () => {
    const html = renderToStaticMarkup(
      createElement(DeliverFooter, {
        task: task({ lifecycle: { state: 'verified', verified: { checks: ['pnpm test'] } } }),
        pending: undefined,
        filesChanged: 3,
      }),
    )
    expect(html).toContain('Ready to deliver')
    expect(html).toContain('3 files changed · Checks passed · Lands on main and pushes')
    expect(html).toContain('Deliver')
  })

  it('turns into the Delivering card in place the moment Deliver is pressed', () => {
    const html = renderToStaticMarkup(
      createElement(DeliverFooter, { task: task(), pending: { taskId: 'task', at: Date.now() }, filesChanged: 3 }),
    )
    expect(html).not.toContain('Ready to deliver')
    expect(html).toContain('You asked to deliver')
    expect(html).toContain('Joining the line')
    expect(html).toContain('data-step-state="live"')
  })

  it('offers Preview landing beside Deliver where the project lands on main', () => {
    const html = renderToStaticMarkup(
      createElement(DeliverFooter, { task: task(), pending: undefined, filesChanged: 3 }),
    )
    expect(html).toContain('Preview landing')
  })

  it('says why Deliver failed', () => {
    const html = renderToStaticMarkup(
      createElement(DeliverFooter, {
        task: task(),
        pending: { taskId: 'task', at: 1, error: 'This thread has no Git checkout to deliver.' },
        filesChanged: null,
      }),
    )
    expect(html).toContain('Ready to deliver')
    expect(html).toContain('This thread has no Git checkout to deliver.')
  })
})

describe('the Delivering card’s controls', () => {
  const card = (entries: DeliveryEntry[], more: Partial<Task> = {}) =>
    renderToStaticMarkup(
      createElement(DeliveryCardView, { entries, deliveryId: 'd1', task: task(more), controls: true }),
    )

  it('offers Stop, Move to front and the queue while waiting in line, with its place', () => {
    const html = card(
      [
        { step: 'requested', by: 'person', at: 1 },
        { step: 'queued', position: 2, at: 2 },
      ],
      {
        delivery: { position: 2, state: 'queued', length: 3 },
      },
    )
    expect(html).toContain('#2 in line')
    expect(html).toContain('Stop')
    expect(html).toContain('Move to front')
    expect(html).toContain('Deliver queue')
    expect(html).toContain('Preview landing')
  })

  it('switches the project’s pre-land review on the card, and shows what a review cost', () => {
    project.status = { deliverMode: 'push', preLandReview: true }
    try {
      const html = card(
        [
          { step: 'merging', at: 1 },
          {
            step: 'review',
            state: 'passed',
            review: { findings: [{ severity: 'note', kind: 'tests', text: 'No test for refunds' }], costUsd: 0.04 },
            at: 2,
          },
          { step: 'checking', command: 'pnpm test', at: 3 },
        ],
        { delivery: { position: 1, state: 'landing', step: 'checking' } },
      )
      expect(html).toContain('Review passed with 1 note')
      expect(html).toContain('· $0.04')
      expect(html).toContain('No test for refunds')
      expect(html).toContain('aria-label="Review before landing"')
    } finally {
      project.status = { deliverMode: 'push' }
    }
  })

  it('offers to land without waiting for CI, with the run’s link, while CI runs', () => {
    const html = card([{ step: 'ci', url: 'https://ci.example/run/7', at: Date.now() - 180_000 }], {
      delivery: { position: 1, state: 'landing', step: 'ci' },
    })
    expect(html).toContain('Waiting for CI')
    expect(html).toContain('· 3m')
    expect(html).toContain('href="https://ci.example/run/7"')
    expect(html).toContain('Land without waiting for CI')
  })

  it('offers Fix with agent, Retry and landing without checks on a failed check, with its output open', () => {
    const html = card([
      { step: 'checking', command: 'pnpm test', at: 1 },
      { step: 'check', command: 'pnpm test', ok: false, output: 'FAIL cart.test.ts', at: 2 },
      { step: 'returned', reason: 'checks', command: 'pnpm test', waiting: true, at: 3 },
    ])
    expect(html).toContain('Delivery failed')
    expect(html).toContain('Fix with agent')
    expect(html).toContain('Retry')
    expect(html).toContain('Land without checks')
    expect(html).toContain('FAIL cart.test.ts')
  })

  it('collapses a delivered card to one line saying where it landed, how long it took and how CI stands', () => {
    const html = card([
      { step: 'requested', by: 'person', at: 0 },
      { step: 'checking', command: 'pnpm check', name: { role: 'suite' }, at: 1_000 },
      { step: 'check', command: 'pnpm check', ok: true, name: { role: 'suite' }, at: 60_000 },
      { step: 'landed', branch: 'main', commit: '5012a8de2', pushed: true, ciAfter: true, at: 192_000 },
      { step: 'main-ci', state: 'running', at: 193_000 },
    ])
    expect(html).toContain('Landed on main as 5012a8d · 3m · CI running')
    expect(html).toContain('aria-expanded="false"')
    // Collapsed, its steps and phases wait for the person to open it.
    expect(html).not.toContain('data-delivery-phase')
  })

  it('groups a running delivery into phases with the live one open, and a failure first with its files', () => {
    const running = card(
      [
        { step: 'requested', by: 'person', at: 1 },
        { step: 'merging', at: 2 },
        { step: 'checking', command: 'pnpm typecheck', name: { role: 'quick' }, at: 3 },
      ],
      { delivery: { position: 1, state: 'landing', step: 'checking' } },
    )
    expect(running).toMatch(/data-delivery-phase="queue"[^>]*data-phase-state="done"/)
    expect(running).toMatch(/data-delivery-phase="checks"[^>]*data-phase-state="live"/)
    expect(running).toContain('Quick check')
    const failed = card([
      {
        step: 'check',
        command: 'pnpm typecheck',
        ok: false,
        name: { role: 'quick' },
        output: 'src/a.ts(1,1): error',
        at: 2,
      },
      { step: 'returned', reason: 'checks', waiting: true, at: 3 },
    ])
    expect(failed.indexOf('data-delivery-failure')).toBeLessThan(failed.indexOf('data-delivery-phase'))
    expect(failed).toContain('Quick check failed')
    expect(failed).toContain('src/a.ts')
  })

  it('offers Deliver again once stopped, Revert once landed, and nothing on an older card', () => {
    expect(card([{ step: 'stopped', at: 1 }])).toContain('Deliver again')
    const landed: DeliveryEntry[] = [{ step: 'landed', branch: 'main', commit: 'abc1234', pushed: true, at: 1 }]
    expect(card(landed)).toContain('Revert')
    const older = renderToStaticMarkup(
      createElement(DeliveryCardView, { entries: landed, deliveryId: 'd0', task: task(), controls: false }),
    )
    expect(older).not.toContain('data-delivery-actions')
  })
})
