// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GrowingRows } from '../src/components/growing-rows'

let near: (() => void)[] = []
beforeEach(() => {
  near = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private seen: (entries: { isIntersecting: boolean }[]) => void) {
        near.push(() => this.seen([{ isIntersecting: true }]))
      }
      observe() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const list = (count: number, reach?: string) =>
  createElement(GrowingRows<string>, {
    items: Array.from({ length: count }, (_, index) => `file ${index}`),
    itemKey: (item) => item,
    reach: reach === undefined ? undefined : (item) => item === reach,
    children: (item) => createElement('p', { role: 'listitem' }, item),
  })
const rows = () => screen.queryAllByRole('listitem').length

it('draws a short list whole and watches nothing', () => {
  render(list(100))
  expect(rows()).toBe(100)
  expect(near).toHaveLength(0)
})

it('draws the first rows of a long list, and more each time the end comes near, to the last', () => {
  render(list(250))
  expect(rows()).toBe(100)
  act(() => near.at(-1)!())
  expect(rows()).toBe(200)
  act(() => near.at(-1)!())
  expect(rows()).toBe(250)
  expect(near).toHaveLength(2)
})

it('draws as far as a row that must be there, and keeps those rows after', () => {
  const { rerender } = render(list(3000, 'file 500'))
  expect(screen.getByText('file 500')).toBeTruthy()
  expect(rows()).toBe(520)
  rerender(list(3000, 'file 2'))
  expect(rows()).toBe(520)
})
