// @vitest-environment jsdom
import { createElement, createRef, useState } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { pastedThreadLink } from '@ramu/shared/chat/linkChips'
import { afterEach, expect, it, vi } from 'vitest'
import { ComposerInput, type ComposerInputHandle } from '../src/composer/ComposerInput'

vi.hoisted(() => {
  const bridge: unknown = new Proxy(() => () => {}, {
    get: (_, key) => (key === 'then' ? undefined : bridge),
    apply: () => () => {},
  })
  ;(window as unknown as { ramu: unknown }).ramu = bridge
})

afterEach(cleanup)

const threads = [{ id: 'task-1', title: 'Fix login' }]
const first = '[Fix login](ramu-thread:task-1)'
const second = '[Add tests](ramu-thread:task-2)'

/** Pastes `text` over `at` in a box holding `draft`; returns the draft then and the sources drawn as chips. */
function paste(draft: string, at: number, text: string) {
  const input = createRef<ComposerInputHandle>()
  let value = draft
  const Box = () => {
    const [shown, setShown] = useState(draft)
    value = shown
    return createElement(ComposerInput, {
      ref: input,
      value: shown,
      onChange: setShown,
      placeholder: '',
      pastedAs: (pasted) => pastedThreadLink(pasted, threads),
    })
  }
  const { container } = render(createElement(Box))
  const box = container.querySelector('[data-composer-input]')!
  act(() => {
    input.current!.focus()
    input.current!.setSelectionRange(at, at)
  })
  fireEvent.paste(box, { clipboardData: { getData: () => text, files: [] } })
  const chips = [...box.querySelectorAll<HTMLElement>('[data-source]')].map((node) => node.dataset.source)
  return { value, chips }
}

it('shows a pasted Copy link as one thread chip, also between words and with several links', () => {
  expect(paste('', 0, first)).toEqual({ value: first, chips: [first] })
  expect(paste('See  now', 4, first)).toEqual({ value: `See ${first} now`, chips: [first] })
  expect(paste('', 0, `${first} and ${second}`)).toEqual({ value: `${first} and ${second}`, chips: [first, second] })
})

it('names a bare link to a known thread, and leaves one it does not know as written', () => {
  expect(paste('See  now', 4, 'ramu-thread:task-1')).toEqual({ value: `See ${first} now`, chips: [first] })
  expect(paste('', 0, 'ramu-thread:task-9')).toEqual({ value: 'ramu-thread:task-9', chips: [] })
})

it.each([
  ['the top', 204, 214, 92],
  ['the bottom', 426, 436, 108],
  ['neither', 300, 320, 100],
])('scrolls a line pressed under the fade at %s edge clear of it', async (_, top, bottom, scroll) => {
  const { container } = render(
    createElement(ComposerInput, { value: 'one\ntwo\nthree', onChange() {}, placeholder: '' }),
  )
  const box = container.querySelector<HTMLElement>('[data-composer-input]')!
  Object.defineProperties(box, { scrollHeight: { value: 900 }, clientHeight: { value: 240 } })
  box.getBoundingClientRect = () => ({ top: 200, bottom: 440 }) as DOMRect
  box.scrollTop = 100
  const rects = Range.prototype.getClientRects
  Range.prototype.getClientRects = () => [{ top, bottom }] as unknown as DOMRectList
  try {
    fireEvent.pointerDown(box)
    document.getSelection()!.collapse(box.firstChild, 1)
    // The press can end outside the box, as a selection dragged past its edge does.
    fireEvent.pointerUp(document.body)
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(box.scrollTop).toBe(scroll)
  } finally {
    Range.prototype.getClientRects = rects
  }
})
