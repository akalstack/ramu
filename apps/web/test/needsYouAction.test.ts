import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Task, ThreadInputRequest } from '@ramu/shared/types'

const state = vi.hoisted(() => ({ viewOnly: false }))

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac', invoke: vi.fn() }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: vi.fn() }) }))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => state.viewOnly }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/workspace/workspace', () => ({ useRowStore: () => null }))
vi.mock('../src/workspace/threadActions', () => ({ runThreadAction: vi.fn() }))

const { NeedsYouAction, rowActions, rowRequest, rowRequestText } =
  await import('../src/sidebar/projects/NeedsYouAction')

const approval: ThreadInputRequest = { sessionId: 's1', requestId: 'r1', kind: 'approval', title: 'Run pnpm test' }
const question: ThreadInputRequest = { sessionId: 's2', requestId: 'r2', kind: 'question', title: 'Which database?' }
const task = (requests: ThreadInputRequest[], extra: Partial<Task> = {}) =>
  ({
    id: 't1',
    title: 'Fix login',
    status: 'active',
    inputSummary: requests.length
      ? {
          count: requests.length,
          approvals: requests.filter((r) => r.kind === 'approval').length,
          connectors: 0,
          requests,
        }
      : null,
    ...extra,
  }) as Task
const render = (t: Task, disabled = false) => renderToStaticMarkup(createElement(NeedsYouAction, { task: t, disabled }))

describe('the Needs you action on a thread row', () => {
  beforeEach(() => {
    state.viewOnly = false
  })

  it('allows once or denies an approval through the same call the approval card makes', async () => {
    const invoke = vi.fn(async () => undefined) as unknown as Parameters<typeof rowActions>[1]['invoke']
    const openRequest = vi.fn()
    const [allow, deny] = rowActions(approval, { invoke, openRequest })
    expect([allow!.label, deny!.label]).toEqual(['Allow once', 'Deny'])
    await allow!.run()
    expect(invoke).toHaveBeenLastCalledWith('agent.replyPermission', 's1', 'r1', true, undefined, 'once')
    await deny!.run()
    expect(invoke).toHaveBeenLastCalledWith('agent.replyPermission', 's1', 'r1', false, undefined, 'once')
    expect(openRequest).not.toHaveBeenCalled()
  })

  it('offers no button for a question, which the row itself opens', () => {
    const invoke = vi.fn(async () => undefined) as unknown as Parameters<typeof rowActions>[1]['invoke']
    expect(rowActions(question, { invoke, openRequest: vi.fn() })).toEqual([])
    expect(render(task([question]))).toBe('')
  })

  it('opens the thread on its card to sign in', () => {
    const invoke = vi.fn(async () => undefined) as unknown as Parameters<typeof rowActions>[1]['invoke']
    const openRequest = vi.fn()
    const actions = rowActions({ ...question, kind: 'connector' }, { invoke, openRequest })
    expect(actions.map((action) => action.label)).toEqual(['Sign in'])
    void actions[0]!.run()
    expect(openRequest).toHaveBeenCalledOnce()
    expect(invoke).not.toHaveBeenCalled()
  })

  it('names the request in each button for screen readers', () => {
    const html = render(task([approval]))
    expect(html).toContain('aria-label="Allow once: Run pnpm test"')
    expect(html).toContain('aria-label="Deny: Run pnpm test"')
  })

  it('answers approvals first when a thread waits on both', () => {
    expect(rowRequest(task([approval, question]))).toBe(approval)
    expect(render(task([approval, question]))).toContain('>Allow once<')
  })

  it('shows nothing for a thread that waits on nothing, is done or archived, or on a view-only device', () => {
    expect(render(task([]))).toBe('')
    expect(render(task([approval], { doneAt: 1 }))).toBe('')
    expect(render(task([approval], { status: 'archived' }))).toBe('')
    state.viewOnly = true
    expect(render(task([approval]))).toBe('')
  })

  it('disables its buttons while the host cannot be reached', () => {
    expect(render(task([approval]), true).match(/disabled=""/g)?.length).toBe(2)
  })

  it('says what kind of request it is when the request has no words', () => {
    expect(rowRequestText({ ...approval, title: '' })).toBe('Approval')
    expect(rowRequestText({ ...question, title: '' })).toBe('Question')
  })
})
