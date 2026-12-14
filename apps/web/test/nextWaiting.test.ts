import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { BriefRow } from '@ramu/shared/needsYou'
import { NEEDS_YOU_ORDER, type NeedsYouPlace } from '@ramu/shared/needsYouOrder'

const state = vi.hoisted(() => ({
  buttons: [] as ComponentProps<'button'>[],
  select: vi.fn(),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key: string) => String(values[key])),
}))
vi.mock('../src/commands', () => ({ formatKeys: () => '⌘↩' }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac' }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: state.select }) }))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ variant: _v, size: _s, ...props }: ComponentProps<'button'> & { variant?: string; size?: string }) => {
    state.buttons.push(props)
    return createElement('button', props)
  },
}))

const { NextWaitingButton, WaitingThreadsProvider, sendThenNext } = await import('../src/needs-you/NextWaiting')

type Items = ComponentProps<typeof WaitingThreadsProvider>['items']

const question = (host: string, taskId: string) =>
  ({ kind: 'blocker', chat: { computerId: host, taskId }, blocker: { kind: 'question' } }) as unknown as BriefRow
const failure = (host: string, taskId: string) =>
  ({ kind: 'failure', chat: { computerId: host, taskId } }) as unknown as BriefRow

/** Needs you's items as the shell reads them: thread rows by place and threads cleanup held. */
const items = (rows: Partial<Record<NeedsYouPlace, BriefRow[]>>, held: { host: string; taskId: string }[] = []) =>
  ({
    groups: Object.fromEntries(NEEDS_YOU_ORDER.map((place) => [place, rows[place] ?? []])),
    held: held.map(({ host, taskId }) => ({ host, held: { taskId } })),
    reminders: [],
    hosts: [{ id: 'mac', data: { tasks: [{ id: 'trip', projectId: 'no-project', channel: { id: 'ramu-chat' } }] } }],
    model: { quiet: [] },
  }) as unknown as Items

const render = (shown: Items, taskId: string) =>
  renderToStaticMarkup(
    createElement(WaitingThreadsProvider, { items: shown, children: createElement(NextWaitingButton, { taskId }) }),
  )

beforeEach(() => {
  state.buttons = []
  vi.clearAllMocks()
})

it('offers the next waiting thread, with how many others wait, once the thread on screen no longer waits', () => {
  const shown = items({ failed: [failure('mac', 'broke')], questions: [question('studio', 'ask')] }, [
    { host: 'mac', taskId: 'held' },
  ])
  const html = render(shown, 'answered')
  expect(html).toContain('Next: 3 threads need you')
  expect(html).toContain('⌘↩')
  // Decide before Failed, across hosts: the question on the other host comes first.
  state.buttons[0]!.onClick!({} as never)
  expect(state.select).toHaveBeenCalledWith('studio', { kind: 'task', taskId: 'ask' })
})

it('stays hidden while the thread on screen still waits, and when nothing else does', () => {
  expect(render(items({ questions: [question('mac', 'ask'), question('mac', 'other')] }), 'ask')).toBe('')
  expect(render(items({ questions: [question('mac', 'ask')] }), 'answered').length).toBeGreaterThan(0)
  expect(render(items({}), 'answered')).toBe('')
  // The same thread on another host is another thread.
  expect(render(items({ questions: [question('studio', 'ask')] }), 'ask')).toContain('Next: 1 thread needs you')
})

it('calls a waiting chat a chat, in its label and its tooltip', () => {
  const html = render(items({ questions: [question('mac', 'trip')] }), 'answered')
  expect(html).toContain('Next: 1 chat needs you')
  expect(html).toContain('Open the next chat that needs you.')
  expect(render(items({ questions: [question('mac', 'trip'), question('mac', 'ask')] }), 'answered')).toContain(
    'Next: 2 chats and threads need you',
  )
})

it('sends with ⌘Enter, then moves on; with nothing else waiting it leaves ⌘Enter to plain send', async () => {
  const calls: string[] = []
  const go = () => calls.push('next')
  const handler = sendThenNext(go, async (context: string) => {
    await Promise.resolve()
    calls.push(`send:${context}`)
  })
  await handler!('ctx')
  expect(calls).toEqual(['send:ctx', 'next'])

  calls.length = 0
  const failing = sendThenNext(go, () => Promise.reject(new Error('offline')))
  await expect(failing!('ctx')).rejects.toThrow('offline')
  expect(calls).toEqual([])

  expect(sendThenNext(null, () => undefined)).toBeUndefined()
})
