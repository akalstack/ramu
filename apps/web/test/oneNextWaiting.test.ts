// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { createElement as el, type ComponentProps } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { askKey, putAskOnScreen } from '@ramu/shared/asksOnScreen'
import { NEEDS_YOU_ORDER } from '@ramu/shared/needsYouOrder'

const state = vi.hoisted(() => ({ select: vi.fn(), go: { current: () => {} } }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'mac' }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: state.select }) }))

const { NextWaitingPill, WaitingThreadsProvider, useGoToNextWaiting } = await import('../src/needs-you/NextWaiting')
const { useCardsOnPage } = await import('../src/needs-you/cardsOnPage')
const { useOnScreen, useSpeaksForHost } = await import('../src/needs-you/onScreen')

type Items = ComponentProps<typeof WaitingThreadsProvider>['items']
const waiting = (...ids: string[]) =>
  ({
    groups: Object.fromEntries(
      NEEDS_YOU_ORDER.map((place) => [
        place,
        place === 'questions'
          ? ids.map((taskId, index) => ({
              kind: 'blocker',
              chat: { computerId: 'mac', taskId, lastActiveAt: index },
              blocker: { kind: 'question' },
            }))
          : [],
      ]),
    ),
    held: [],
    reminders: [],
    hosts: [{ id: 'mac', data: { tasks: ids.map((id) => ({ id, title: `Thread ${id}` })) } }],
    model: { quiet: [] },
  }) as unknown as Items

interface PaneProps {
  taskId: string
  main: boolean
  covered?: boolean
}
const nexts: Record<string, (() => void) | null> = {}
/** A conversation pane as TaskPane and AgentView draw one. */
function Pane({ taskId, main, covered = false }: PaneProps) {
  useOnScreen(!covered, { host: 'mac', taskId, main, box: true })
  const go = useGoToNextWaiting()
  const speaks = useSpeaksForHost('mac', taskId)
  nexts[taskId] = go
  return el('section', { 'data-pane': taskId, 'data-speaks': speaks }, el(NextWaitingPill, { taskId }))
}
const window_ = (items: Items, panes: PaneProps[]) =>
  el(WaitingThreadsProvider, {
    items,
    goRef: state.go,
    children: panes.map((pane) => el(Pane, { key: pane.taskId, ...pane })),
  })
const pills = () =>
  [...document.querySelectorAll('[data-next-waiting]')].map((pill) => ({
    over: pill.closest('[data-pane]')!.getAttribute('data-pane'),
    says: pill.getAttribute('aria-label'),
  }))
const speakers = () =>
  [...document.querySelectorAll('[data-speaks="true"]')].map((pane) => pane.getAttribute('data-pane'))

const project = { taskId: 'project', main: true }
const thread = { taskId: 'thread', main: false }

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

it('shows one Next over the project, the same with a thread open beside it', () => {
  const items = waiting('a', 'b')
  const { rerender } = render(window_(items, [project]))
  expect(pills()).toEqual([{ over: 'project', says: '2 need you · Next — Next: question in Thread a' }])
  const pill = document.querySelector('[data-next-waiting]')
  rerender(window_(items, [thread, project]))
  expect(pills()).toHaveLength(1)
  rerender(window_(items, [project]))
  // The same button all along, so it neither blinks nor comes in again.
  expect(document.querySelector('[data-next-waiting]')).toBe(pill)
})

it('leaves out the thread already open beside, from what it names and from the count', () => {
  render(window_(waiting('thread', 'a', 'project'), [project, thread]))
  expect(pills()).toEqual([{ over: 'project', says: '1 needs you · Next — Next: question in Thread a' }])
})

it('is gone, with every way to go on, when all that waits is on screen', () => {
  render(window_(waiting('thread', 'project'), [project, thread]))
  expect(pills()).toEqual([])
  expect(nexts).toEqual({ project: null, thread: null })
  state.go.current()
  expect(state.select).not.toHaveBeenCalled()
})

it('stands over the visible conversation while the main one is covered', () => {
  const items = waiting('a')
  const { rerender } = render(window_(items, [{ ...project, covered: true }, thread]))
  expect(pills().map((pill) => pill.over)).toEqual(['thread'])
  expect(speakers()).toEqual(['thread'])
  rerender(window_(items, [project, thread]))
  expect(pills().map((pill) => pill.over)).toEqual(['project'])
  // What is about the host, such as waiting for it to come back, is said in one of them too.
  expect(speakers()).toEqual(['project'])
})

it('opens the same thread from the shortcut and from either message box', () => {
  render(window_(waiting('thread', 'a', 'b'), [project, thread]))
  for (const go of [state.go.current, nexts.project!, nexts.thread!]) act(() => go())
  expect(state.select.mock.calls.map(([, { taskId }]) => taskId)).toEqual(['a', 'a', 'a'])
})

it('gives way while the card it leads to, or anything being answered, is on screen', () => {
  render(window_(waiting('a', 'b'), [project]))
  const during = (ask: Parameters<typeof putAskOnScreen>[0]) => {
    let gone = () => {}
    act(() => void (gone = putAskOnScreen(ask)))
    const shown = pills().length
    act(() => gone())
    return shown
  }
  const card = (taskId: string) => ({ thread: askKey({ host: 'mac', taskId }), form: false })
  expect(during(card('a'))).toBe(0)
  // Another waiting thread's card leaves Next where it leads.
  expect(during(card('b'))).toBe(1)
  expect(during({ form: true })).toBe(0)
  expect(pills()).toHaveLength(1)
  // The shortcut still goes on.
  act(() => state.go.current())
  expect(state.select).toHaveBeenCalled()
})

it('goes to the question on a card in the conversation on screen, and to its thread when no card asks it', () => {
  const asking = (kind: string) => {
    const items = waiting('a')
    for (const row of Object.values(items.groups).flat()) Object.assign(row, { blocker: { kind } })
    return items
  }
  const show = vi.fn((_taskId: string, _missing: () => void) => true)
  function Cards({ seen }: { seen: boolean }) {
    useCardsOnPage('mac', seen, show)
    return null
  }
  const draw = (items: Items, seen = true) => render(el('div', {}, el(Cards, { seen }), window_(items, [project])))
  draw(asking('question'))
  act(() => state.go.current())
  expect(show.mock.calls.map(([taskId]) => taskId)).toEqual(['a'])
  expect(state.select).not.toHaveBeenCalled()
  // It turned out not to be drawn, such as in a fold: the thread opens after all.
  show.mock.calls[0]![1]()
  expect(state.select).toHaveBeenCalledTimes(1)
  // No card asks it, an approval, which only its thread can take, or a conversation behind something else.
  show.mockReturnValueOnce(false)
  act(() => state.go.current())
  cleanup()
  draw(asking('approval'))
  act(() => state.go.current())
  cleanup()
  draw(asking('question'), false)
  act(() => state.go.current())
  expect(state.select).toHaveBeenCalledTimes(4)
  expect(show).toHaveBeenCalledTimes(2)
})
