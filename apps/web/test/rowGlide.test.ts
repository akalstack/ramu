// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SelectionGlide } from '../src/components/selection-glide'
import { RowGlide } from '../src/navigation/RowGlide'

const moves: [string, unknown][] = []
beforeEach(() => {
  moves.length = 0
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  Element.prototype.animate = function (frames) {
    moves.push([(this as HTMLElement).dataset.taskId ?? 'fill', (frames as Keyframe[])[0]!.transform])
    return { cancel() {}, addEventListener() {} } as unknown as Animation
  }
  // Rows stand 30px apart in the order they are drawn.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const row = this.closest('[data-task-id]')
    const top = [...document.querySelectorAll('[data-task-id]')].indexOf(row!) * 30
    return { top, left: 0, height: 30, width: 200 } as DOMRect
  })
})
afterEach(() => {
  cleanup()
  document.documentElement.removeAttribute('data-keyboard-action')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const list = (ids: string[], order = ids.join(' ')) =>
  createElement(RowGlide, {
    order,
    children: ids.map((id) => createElement('div', { key: id, 'data-task-id': id, 'data-thread-motion-row': '' }, id)),
  })

it('moves rows from their old places when the order changes, and brings a new one in', () => {
  const view = render(list(['a', 'b']))
  expect(moves).toEqual([])
  view.rerender(list(['b', 'a', 'c']))
  expect(moves).toEqual([
    ['b', 'translate(0px, 30px)'],
    ['a', 'translate(0px, -30px)'],
    ['c', 'translate(0px, -6px)'],
  ])
})

it('moves nothing while the list is filtered', () => {
  const view = render(list(['a', 'b']))
  view.rerender(list(['b'], ''))
  view.rerender(list(['a'], ''))
  view.rerender(list(['a', 'b']))
  expect(moves).toEqual([])
})

const chosen = (id: string) =>
  createElement(
    'div',
    null,
    ['a', 'b', 'c'].map((row) =>
      createElement(
        'div',
        { key: row, 'data-task-id': row },
        row === id && createElement(SelectionGlide, { group: 't' }),
      ),
    ),
  )

it('glides the highlight from the row chosen before, but not for the keyboard', () => {
  const view = render(chosen('a'))
  view.rerender(chosen('c'))
  expect(moves).toEqual([['fill', 'translate(0px, -60px)']])
  document.documentElement.setAttribute('data-keyboard-action', '')
  view.rerender(chosen('a'))
  expect(moves).toHaveLength(1)
})
