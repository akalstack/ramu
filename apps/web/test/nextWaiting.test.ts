import { readFileSync } from 'node:fs'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { BriefRow } from '@ramu/shared/needsYou'
import { NEEDS_YOU_ORDER, type NeedsYouPlace } from '@ramu/shared/needsYouOrder'

const state = vi.hoisted(() => ({
  buttons: [] as ComponentProps<'button'>[],
  select: vi.fn(),
  overrides: {} as Record<string, string | null>,
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key: string) => String(values[key])),
}))
vi.mock('../src/shortcutOverrides', () => ({
  NEXT_NEEDS_YOU_KEYS: 'mod+alt+n',
  formatKeys: (keys: string) => (keys === 'mod+alt+n' ? '⌥⌘N' : keys),
  useShortcutOverrides: () => [state.overrides, () => {}],
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac' }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: state.select }) }))
vi.mock('@/components/desktop-button', () => ({
  Button: ({
    variant: _v,
    size: _s,
    round: _r,
    ...props
  }: ComponentProps<'button'> & { variant?: string; size?: string; round?: boolean }) => {
    state.buttons.push(props)
    return createElement('button', props)
  },
}))

const { putOnScreen } = await import('../src/needs-you/onScreen')
const { NextWaitingPill, WaitingThreadsProvider, sendThenNext, waitingOrderFromItems } =
  await import('../src/needs-you/NextWaiting')

type Items = ComponentProps<typeof WaitingThreadsProvider>['items']

const question = (host: string, taskId: string, lastActiveAt = 100) =>
  ({
    kind: 'blocker',
    chat: { computerId: host, taskId, lastActiveAt },
    blocker: { kind: 'question' },
  }) as unknown as BriefRow
const failure = (host: string, taskId: string, lastActiveAt = 100) =>
  ({ kind: 'failure', chat: { computerId: host, taskId, lastActiveAt } }) as unknown as BriefRow

/** Needs you's items as the shell reads them: thread rows by place and threads cleanup held. */
const items = (
  rows: Partial<Record<NeedsYouPlace, BriefRow[]>>,
  held: { host: string; taskId: string; title?: string; at?: number }[] = [],
  tasks: Record<string, { id: string; title: string; projectId?: string; channel?: { id: string } }[]> = {},
) =>
  ({
    groups: Object.fromEntries(NEEDS_YOU_ORDER.map((place) => [place, rows[place] ?? []])),
    held: held.map(({ host, taskId, title, at = 100 }) => ({ host, held: { taskId, title, at } })),
    reminders: [],
    hosts: [
      {
        id: 'mac',
        data: {
          tasks: tasks.mac ?? [
            { id: 'trip', title: 'Plan trip', projectId: 'no-project', channel: { id: 'ramu-chat' } },
            { id: 'broke', title: 'Fix CI failure', projectId: 'p' },
            { id: 'ask', title: 'Review API schema', projectId: 'p' },
            { id: 'other', title: 'Update billing copy', projectId: 'p' },
            { id: 'held', title: 'Cleanup branch', projectId: 'p' },
          ],
        },
      },
      {
        id: 'studio',
        data: {
          tasks: tasks.studio ?? [{ id: 'ask', title: 'Remote studio question', projectId: 'p' }],
        },
      },
    ],
    model: { quiet: [] },
  }) as unknown as Items

/** One conversation on screen, with its message box. */
const render = (shown: Items, taskId: string) => {
  const leave = putOnScreen({ host: 'mac', taskId, main: true, box: true })
  const html = renderToStaticMarkup(
    createElement(WaitingThreadsProvider, { items: shown, children: createElement(NextWaitingPill, { taskId }) }),
  )
  leave()
  return html
}

beforeEach(() => {
  state.buttons = []
  state.overrides = {}
  vi.clearAllMocks()
})

it('shows compact count, next thread title on hover, and opens oldest waiting first across hosts', () => {
  const shown = items(
    {
      failed: [failure('mac', 'broke', 50)],
      questions: [question('mac', 'other', 300), question('studio', 'ask', 100)],
    },
    [{ host: 'mac', taskId: 'held', at: 200 }],
  )
  const html = render(shown, 'answered')
  expect(html).toContain('4 need you · Next')
  expect(state.buttons[0]!.title).toBe('Next: question in Remote studio question (⌥⌘N)')
  // Decide before Failed, and oldest waiting first within questions: studio:ask (100) before mac:other (300).
  const blur = vi.fn()
  state.buttons[0]!.onClick!({ currentTarget: { blur } } as never)
  expect(blur).toHaveBeenCalled()
  expect(state.select).toHaveBeenCalledWith('studio', { kind: 'task', taskId: 'ask' })
})

it('skips the current thread and hides only when no other thread needs you', () => {
  // Two threads waiting, currently viewing one of them -> shows 1 other and opens the other.
  const two = items({ questions: [question('mac', 'ask', 100), question('mac', 'other', 200)] })
  const html = render(two, 'ask')
  expect(html).toContain('1 needs you · Next')
  expect(state.buttons[0]!.title).toBe('Next: question in Update billing copy (⌥⌘N)')
  state.buttons[0]!.onClick!({ currentTarget: { blur() {} } } as never)
  expect(state.select).toHaveBeenCalledWith('mac', { kind: 'task', taskId: 'other' })

  // Only the current thread needs you -> hidden.
  expect(render(items({ questions: [question('mac', 'ask')] }), 'ask')).toBe('')
  // Nothing needs you -> hidden.
  expect(render(items({}), 'answered')).toBe('')
  // The same taskId on another host is another thread.
  expect(render(items({ questions: [question('studio', 'ask')] }), 'ask')).toContain('1 needs you · Next')
})

it('says what comes next when there is room, and opens it at its request', () => {
  const asking = question('studio', 'ask') as Extract<BriefRow, { kind: 'blocker' }>
  asking.chat.inputSummary = {
    count: 1,
    approvals: 0,
    connectors: 0,
    requests: [{ requestId: 'q1', sessionId: 'chat', kind: 'question', title: 'Which one?' }],
  } as never
  const html = render(items({ questions: [asking] }), 'answered')
  // The wide words and the short count are both drawn; the container's width picks one.
  expect(html).toContain('Next: question in Remote studio question</span>')
  expect(html).toContain('1 needs you · Next</span>')
  state.buttons[0]!.onClick!({ currentTarget: { blur() {} } } as never)
  expect(state.select).toHaveBeenCalledWith('studio', {
    kind: 'task',
    taskId: 'ask',
    sessionId: 'chat',
    requestId: 'q1',
  })
})

it('respects custom shortcut overrides in the tooltip', () => {
  state.overrides = { 'task.nextNeedsYou': null }
  render(items({ questions: [question('mac', 'ask')] }), 'answered')
  expect(state.buttons[0]!.title).toBe('Next: question in Review API schema')
})

it('orders waitingOrderFromItems oldest waiting first within a place', () => {
  const shown = items({
    questions: [question('mac', 'other', 500), question('mac', 'ask', 100), question('studio', 'ask', 250)],
  })
  expect(waitingOrderFromItems(shown).map((entry) => `${entry.host}:${entry.taskId}`)).toEqual([
    'mac:ask',
    'studio:ask',
    'mac:other',
  ])
})

it('floats above the composer stack without shifting layout or colliding with ScrollToLatestButton', () => {
  const view = readFileSync(new URL('../src/views/AgentView.tsx', import.meta.url), 'utf8')
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const pill = readFileSync(new URL('../src/needs-you/NextWaiting.tsx', import.meta.url), 'utf8')

  expect(app).not.toContain('NextWaitingButton')
  const slotIndex = view.indexOf('data-scroll-to-latest-slot=""')
  const pillIndex = view.indexOf('<NextWaitingPill', slotIndex)
  const stackIndex = view.indexOf('<ComposerStack>', slotIndex)
  expect(slotIndex).toBeGreaterThan(-1)
  expect(pillIndex).toBeGreaterThan(slotIndex)
  expect(pillIndex).toBeLessThan(stackIndex)
  // Right-aligned, matching floating height, and shrinks clear of the centered scroll button when active.
  expect(pill).toContain('inset-e-0 bottom-2 h-[30px]')
  expect(pill).toContain("[[data-scroll-to-latest-slot]:has([data-active='true'])_&]:max-w-[calc(50%-23px)]")
})

it('sends and then moves on; with nothing else waiting returns undefined', async () => {
  const calls: string[] = []
  const go = () => calls.push('next')
  const handler = sendThenNext(go, async (context: string) => {
    await Promise.resolve()
    calls.push(`send:${context}`)
  })
  await handler!('ctx')
  expect(calls).toEqual(['send:ctx', 'next'])

  calls.length = 0
  const failing = sendThenNext(go, (_context: string) => Promise.reject(new Error('offline')))
  await expect(failing!('ctx')).rejects.toThrow('offline')
  expect(calls).toEqual([])

  expect(sendThenNext(null, () => undefined)).toBeUndefined()
})
