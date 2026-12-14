// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HOVER_OPEN_DELAY_MS, useHoverIntent } from '../src/lib/hoverIntent'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup() {
  const row = document.createElement('div')
  let hovered = true
  vi.spyOn(row, 'matches').mockImplementation(() => hovered)
  document.body.append(row)
  const view = renderHook(({ blocked }) => useHoverIntent(blocked), { initialProps: { blocked: false } })
  const props = () => view.result.current.triggerProps
  return {
    view,
    row,
    move: (buttons = 0) =>
      act(() => props().onPointerMove({ currentTarget: row, pointerType: 'mouse', buttons } as never)),
    press: () => act(() => props().onPointerDown()),
    blur: (stillOver: boolean) =>
      act(() => {
        hovered = stillOver
        props().onBlur({ currentTarget: row, relatedTarget: null } as never)
      }),
    wait: () => act(() => void vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS)),
  }
}

it('stays away when the pressed row loses focus under the pointer, as opening its thread does', () => {
  const { view, move, press, blur, wait } = setup()
  move()
  press()
  blur(true)
  move()
  wait()
  expect(view.result.current.open).toBe(false)
  blur(false)
  move()
  wait()
  expect(view.result.current.open).toBe(true)
})

it('does not open for a drag passing over', () => {
  const { view, move, wait } = setup()
  move(1)
  wait()
  expect(view.result.current.open).toBe(false)
})

it('closes while blocked, and on a scroll that moves its row but no other', () => {
  const { view, move, wait } = setup()
  move()
  wait()
  const elsewhere = document.createElement('div')
  document.body.append(elsewhere)
  act(() => void elsewhere.dispatchEvent(new Event('scroll')))
  expect(view.result.current.open).toBe(true)
  view.rerender({ blocked: true })
  expect(view.result.current.open).toBe(false)
  view.rerender({ blocked: false })
  move()
  wait()
  act(() => void document.body.dispatchEvent(new Event('scroll')))
  expect(view.result.current.open).toBe(false)
})
