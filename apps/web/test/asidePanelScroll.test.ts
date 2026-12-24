// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { createElement, useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Aside } from '@ramu/shared/types'

const invoke = vi.hoisted(() => vi.fn(() => new Promise(() => {})))
/** What watches a size, told after the test changes one, as the browser does after layout. */
const watching = new Set<() => void>()
let content = 2000
vi.mock('../src/i18n', () => ({ useLanguage: () => {}, t: (text: string) => text }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke }) }))
vi.mock('../src/composer/usePanelDraft', () => ({
  usePanelDraft: () => ({ draft: 'And the tests?', setDraft: () => {}, putBack: () => true }),
}))
vi.mock('../src/composer/Composer', () => ({
  Composer: ({ onSubmit }: { onSubmit: () => void }) => createElement('button', { onClick: onSubmit }, 'send'),
}))
vi.mock('../src/composer/ComposerInput', () => ({ focusComposer: () => {} }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: () => {} }))
vi.mock('../src/models/ModelBar', () => ({ ModelBar: () => null }))
vi.mock('../src/models/ModelSets', () => ({ useModelSets: () => ({ preferences: null }) }))
vi.mock('@ramu/shared/providers/workModel', () => ({
  resolveWorkModel: () => null,
  withWorkModel: (settings: unknown) => settings,
}))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: {} }) }))
vi.mock('../src/chat/ChatMotion', () => ({ ChatStatus: ({ label }: { label: string }) => label }))
vi.mock('../src/views/agent/components/AssistantText', () => ({
  AssistantText: ({ event }: { event: { text: string } }) => event.text,
}))
vi.mock('../src/views/agent/components/UserMessage', () => ({
  UserBubble: ({ children }: { children: ReactNode }) => children,
}))
// The list as far as this goes: it draws its rows in a scroller, and keeps the end when told to as they change.
vi.mock('@legendapp/list/react', () => ({
  LegendList: ({
    ref,
    data,
    renderItem,
    onReady,
    maintainScrollAtEnd,
    ListFooterComponent,
    className,
  }: {
    ref: Ref<unknown>
    data: { key: string }[]
    renderItem: (info: { item: { key: string }; index: number }) => ReactNode
    onReady: () => void
    maintainScrollAtEnd: unknown
    ListFooterComponent: ReactNode
    className: string
  }) => {
    const scroller = useRef<HTMLDivElement>(null)
    const toEnd = () => {
      const element = scroller.current!
      element.scrollTop = element.scrollHeight - element.clientHeight
    }
    useImperativeHandle(ref, () => ({
      getScrollableNode: () => scroller.current,
      getState: () => ({ listen: () => () => {}, isFollowingEnd: true }),
      scrollToEnd: toEnd,
      anchorVisibleContent: () => undefined,
    }))
    useLayoutEffect(() => onReady(), [onReady])
    const keys = data.map((row) => row.key).join()
    const drawn = useRef('')
    useLayoutEffect(() => {
      if (drawn.current !== keys && maintainScrollAtEnd) toEnd()
      drawn.current = keys
    }, [keys, maintainScrollAtEnd])
    return createElement(
      'div',
      { ref: scroller, className },
      data.map((item, index) => createElement('div', { key: item.key }, renderItem({ item, index }))),
      ListFooterComponent,
    )
  },
}))

const { AsidePanel } = await import('../src/views/agent/components/AsidePanel')

const exchange = (answered: boolean): Aside[] => [
  {
    id: 'a1',
    createdAt: 1,
    quote: '',
    quoteFrom: 'assistant',
    messages: [
      { id: 'q1', role: 'user', text: 'What changed?', at: 1 },
      ...(answered ? [{ id: 'r1', role: 'assistant' as const, text: 'Two files.', at: 2 }] : []),
    ],
  } as Aside,
]

beforeEach(() => {
  content = 2000
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: () => void) {}
      observe() {
        watching.add(this.callback)
      }
      unobserve() {}
      disconnect() {
        watching.delete(this.callback)
      }
    },
  )
  // The scroller: 400px of view over 2000px of content, clamped as a browser clamps it.
  const tops = new WeakMap<Element, number>()
  Object.defineProperties(HTMLElement.prototype, {
    scrollHeight: { configurable: true, get: () => content },
    clientHeight: { configurable: true, get: () => 400 },
    scrollTop: {
      configurable: true,
      get(this: Element) {
        return tops.get(this) ?? 0
      },
      set(this: Element, top: number) {
        tops.set(this, Math.min(Math.max(0, top), content - 400))
      },
    },
  })
})
afterEach(() => {
  // Unmounted, so no timer of the panel's runs once the file's DOM is gone.
  cleanup()
  vi.unstubAllGlobals()
  watching.clear()
})

function panel(asides: Aside[]) {
  const props = {
    sessionId: 's',
    open: { quote: '', from: 'assistant' as const },
    onClose: () => {},
    onQuote: () => {},
    onPromote: () => {},
    tab: true,
  }
  const view = render(createElement(AsidePanel, { ...props, asides }))
  const scroller = view.container.querySelector<HTMLDivElement>('.agent-panel-body')!
  return {
    scroller,
    send: () => fireEvent.click(view.getByText('send')),
    scrollUp: () =>
      act(() => {
        fireEvent.wheel(scroller, { deltaY: -400 })
        scroller.scrollTop = 500
        fireEvent.scroll(scroller)
      }),
    receive: (next: Aside[]) => view.rerender(createElement(AsidePanel, { ...props, asides: next })),
  }
}

it('brings a sent question to the end, wherever the reader was', () => {
  const aside = panel(exchange(true))
  aside.scrollUp()
  aside.send()
  expect(aside.scroller.scrollTop).toBe(1600)
})

it('does not pull a reader down when the answer arrives while they read higher up', () => {
  const aside = panel(exchange(false))
  aside.scrollUp()
  aside.receive(exchange(true))
  expect(aside.scroller.scrollTop).toBe(500)
})

it('follows an answer that arrives while the reader is at the end', () => {
  const aside = panel(exchange(false))
  aside.scroller.scrollTop = 0
  aside.receive(exchange(true))
  expect(aside.scroller.scrollTop).toBe(1600)
})

it('keeps the last line above the message box as the box grows', () => {
  const aside = panel(exchange(true))
  aside.scroller.scrollTop = 1600
  const space = aside.scroller.lastElementChild!
  const box = (height: number) =>
    act(() => {
      Object.defineProperty(space, 'offsetHeight', { configurable: true, value: height })
      content = 1900 + height
      for (const told of watching) told()
    })
  box(116)
  box(246)
  expect(aside.scroller.scrollTop).toBe(1900 + 246 - 400)
})
