// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { Collapsible } from '@base-ui/react/collapsible'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import type { AgentEvent } from '@ramu/shared/types'
import { FoldPanel } from '../src/chat/FoldPanel'
import { FoundEvent, includesEvent, InFoundRow } from '../src/chat/unfold'
import { TranscriptFind } from '../src/views/agent/components/TranscriptFind'

// A conversation whose rows are 1000px high in a 600px view; only rows near the view and the match's own are drawn.
const ROW = 1000
let top = 0
let rows: string[] = []
/** Added above the first row once a far row is drawn, as rows with guessed heights take their real ones. */
let grown = 0
let marked: Record<string, Range[]> = {}
const onSearch = vi.fn()

const eventOf = (block: ChatBlock) => (block as { event: AgentEvent }).event
const block = (text: string) => ({ kind: 'event', event: { kind: 'text', text } }) as ChatBlock

function Row({ block, index }: { block: ChatBlock; index: number }) {
  const found = useContext(FoundEvent)
  const holds = !!found && includesEvent(block, found)
  const text = eventOf(block) as { text: string }
  const words = createElement('p', {}, text.text)
  const body: ReactNode = text.text.includes('folded')
    ? createElement(
        Collapsible.Root,
        {},
        createElement(Collapsible.Trigger, {}, 'Steps'),
        createElement(FoldPanel, { events: [block] }, words),
      )
    : words
  return createElement(
    'div',
    { 'data-block-index': index, 'data-found-row': holds ? '' : undefined },
    createElement(InFoundRow.Provider, { value: holds }, body),
  )
}

function Conversation({ texts, drawn }: { texts: string[]; drawn: number[] }) {
  const scroller = useRef<HTMLDivElement>(null)
  const [found, setFound] = useState<AgentEvent | null>(null)
  const kept = useRef(new Map<number, ChatBlock>())
  const blocks = useMemo(
    () =>
      texts.map((text, index) => {
        const known = kept.current.get(index)
        if (known && (eventOf(known) as { text: string }).text === text) return known
        const next = block(text)
        kept.current.set(index, next)
        return next
      }),
    [texts],
  )
  const source = useMemo(() => {
    const order = new Map(blocks.map((item, index) => [eventOf(item), index]))
    return {
      blocks,
      sequences: order,
      reports: { rows: new Map(), left: new Map(), asked: new Set<ChatBlock>(), later: new Map(), older: new Map() },
      answers: () => undefined,
      callLine: () => '',
      groupLine: () => '',
      earlier: () => undefined,
      earlierLine: () => '',
    }
  }, [blocks])
  return createElement(
    FoundEvent.Provider,
    { value: found },
    createElement(
      'div',
      { ref: scroller, 'data-testid': 'view' },
      blocks.map((item, index) =>
        drawn.includes(index) || eventOf(item) === found
          ? createElement(Row, { key: index, block: item, index })
          : null,
      ),
    ),
    createElement(TranscriptFind, {
      scroller,
      source,
      found,
      loading: false,
      onSearch,
      onFound: setFound,
      onClose: () => {},
    }),
  )
}

const layout = (element: Element): DOMRect => {
  const row = element.closest('[data-block-index]')
  const at = row ? Number((row as HTMLElement).dataset.blockIndex) * ROW + grown - top : 0
  return (
    row ? { top: at, bottom: at + 20, left: 0, right: 9, height: 20, width: 9 } : { top: 0, bottom: 600 }
  ) as DOMRect
}
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
  })
  top = 0
  grown = 0
  marked = {}
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('CSS', {
    escape: (value: string) => value,
    highlights: {
      set: (name: string, ranges: Range[]) => (marked[name] = ranges),
      delete: (name: string) => delete marked[name],
    },
  })
  vi.stubGlobal(
    'Highlight',
    class {
      constructor(...ranges: Range[]) {
        return ranges
      }
    },
  )
  Element.prototype.getAnimations = () => []
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.classList.contains('chat-find-bar') ? ({ top: 0, bottom: 100 } as DOMRect) : layout(this)
  })
  Range.prototype.getBoundingClientRect = function (this: Range) {
    return layout(this.startContainer.parentElement!)
  }
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() => top)
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value: number) => {
    top = Math.max(0, Math.min(value, rows.length * ROW))
    // Arriving far up, the rows there take their real heights.
    if (top < 40 * ROW) grown = 300
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const wait = async (ms = 1500) => {
  for (let passed = 0; passed < ms; passed += 100) await act(() => vi.advanceTimersByTimeAsync(100))
}
const open = async (texts: string[], drawn: number[], at: number) => {
  rows = texts
  top = at * ROW
  const view = render(createElement(Conversation, { texts, drawn }))
  await wait(200)
  return (next: string[], shown = drawn) => {
    rows = next
    view.rerender(createElement(Conversation, { texts: next, drawn: shown }))
  }
}
const type = async (words: string) => {
  fireEvent.change(screen.getByLabelText('Find in conversation'), { target: { value: words } })
  await wait()
}
const press = async (name: string) => {
  fireEvent.click(screen.getByLabelText(name))
  await wait()
}
const count = () => document.querySelector('.chat-find-count')!.textContent
/** Where the current match is, from the middle of what the bar leaves clear. */
const offCentre = () => {
  const [range] = marked['chat-find-current'] ?? []
  if (!range) return null
  const off = Math.round(range.getBoundingClientRect().top + 10 - 350)
  // Less than a pixel away is there.
  return Math.abs(off) <= 1 ? 0 : off
}

const long = () => Array.from({ length: 200 }, (_, index) => (index % 50 === 10 ? `oat ${index}` : `row ${index}`))

it('starts at the match nearest what is read, and shows each one it steps to, however far', async () => {
  await open(long(), [100, 101], 100)
  await type('oat')
  expect(count()).toBe('2 of 4')
  expect(offCentre()).toBe(0)
  await press('Previous match')
  expect([count(), offCentre()]).toEqual(['1 of 4', 0])
  await press('Previous match')
  expect([count(), offCentre()]).toEqual(['4 of 4', 0])
  await press('Next match')
  await press('Next match')
  expect([count(), offCentre()]).toEqual(['2 of 4', 0])
})

it('opens the fold a match is in, and leaves the others closed', async () => {
  const texts = long().map((text, index) => (index === 60 ? 'folded oat' : index === 101 ? 'folded row' : text))
  await open(texts, [100, 101], 100)
  await type('oat')
  expect([count(), offCentre()]).toEqual(['2 of 4', 0])
  expect(screen.getByText('folded oat').closest('[hidden]')).toBeNull()
  expect(screen.queryByText('folded row')).toBeNull()
})

it('keeps the same match while the agent writes, and leaves the view where the person puts it', async () => {
  const texts = long()
  const update = await open(texts, [100, 101], 100)
  await type('oat')
  update([...texts, 'more oat'])
  await wait()
  expect([count(), offCentre()]).toEqual(['2 of 5', 0])
  fireEvent.wheel(screen.getByTestId('view'))
  top = 150 * ROW
  update([...texts, 'more oat', 'and oat'])
  await wait()
  expect(count()).toBe('2 of 6')
  expect(top).toBe(150 * ROW)
})

it('does not count what turns out not to be drawn', async () => {
  // The link's words are drawn by another name: nothing in the row holds them.
  const texts = long()
  await open(texts, [100, 101], 100)
  vi.spyOn(document, 'createTreeWalker').mockImplementation((root) => {
    const real = Object.getPrototypeOf(document).createTreeWalker.call(document, root, NodeFilter.SHOW_TEXT, {
      acceptNode: (node: Node) => (node.textContent === 'oat 60' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    })
    return real as TreeWalker
  })
  await type('oat')
  await wait(4000)
  expect([count(), offCentre()]).toEqual(['2 of 3', 0])
})

it('reads, marks and draws nothing while the bar is open without words, or once it is closed', async () => {
  const walked = vi.spyOn(document, 'createTreeWalker')
  const watched = vi.spyOn(MutationObserver.prototype, 'observe')
  const conversation = () => screen.getByTestId('view')
  const watching = () => watched.mock.calls.filter(([target]) => target === conversation()).length
  const drawn = () => conversation().querySelectorAll('[data-block-index]').length
  onSearch.mockClear()
  const texts = long()
  const update = await open(texts, [100, 101], 100)
  update([...texts, 'more'])
  await wait()
  expect([watching(), walked.mock.calls.length, drawn()]).toEqual([0, 0, 2])
  expect(onSearch).not.toHaveBeenCalledWith(true)
  await type('oat')
  // The match's own row, and the two on screen.
  expect([watching(), drawn()]).toEqual([1, 3])
  expect(onSearch).toHaveBeenLastCalledWith(true)
  await type('')
  expect(onSearch).toHaveBeenLastCalledWith(false)
  expect([marked, drawn()]).toEqual([{}, 2])
  walked.mockClear()
  update([...texts, 'more', 'and more'])
  await wait()
  expect(walked).not.toHaveBeenCalled()
  await type('oat')
  cleanup()
  expect(marked).toEqual({})
  expect(onSearch).toHaveBeenLastCalledWith(false)
})

it('reads only the row being written again, and keeps marking it while it is written', async () => {
  const texts = [...long().slice(0, 100), 'oat stays', 'a reply']
  const update = await open(texts, [100, 101], 100)
  await type('oat')
  const walked = vi.spyOn(document, 'createTreeWalker')
  // Something new every 50 ms, sooner than the marks settle.
  for (let n = 1; n <= 12; n++) {
    update([...texts.slice(0, 101), `a reply${' oat'.repeat(n)}`])
    await act(() => vi.advanceTimersByTimeAsync(50))
  }
  expect(marked['chat-find']!.length).toBeGreaterThan(5)
  const still = document.querySelector('[data-block-index="100"]')!
  expect(walked.mock.calls.some(([root]) => root === still || still.contains(root))).toBe(false)
})
