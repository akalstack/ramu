// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HOVER_OPEN_DELAY_MS, useHoverIntent } from '../src/lib/hoverIntent'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

/** Focus on the row itself, by the keyboard. */
const sameTarget = (row: HTMLElement) => ({ target: row, currentTarget: row })

function setup(options: Parameters<typeof useHoverIntent>[1] = {}) {
  const row = document.createElement('div')
  let hovered = true
  vi.spyOn(row, 'matches').mockImplementation(() => hovered)
  document.body.append(row)
  const view = renderHook(({ blocked }) => useHoverIntent(blocked, options), { initialProps: { blocked: false } })
  const props = () => view.result.current.triggerProps
  return {
    view,
    row,
    move: (buttons = 0) =>
      act(() => props().onPointerMove({ currentTarget: row, pointerType: 'mouse', buttons } as never)),
    leave: () => act(() => props().onPointerLeave()),
    focus: () => act(() => props().onFocus(sameTarget(row) as never)),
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

it('keeps away from a button on the row, and comes back once the pointer is on the row again', () => {
  const { view, row, move, wait } = setup()
  const button = row.appendChild(document.createElement('button'))
  const reach = () =>
    act(() =>
      view.result.current.triggerProps.onPointerMove({
        target: button,
        currentTarget: row,
        pointerType: 'mouse',
        buttons: 0,
      } as never),
    )
  move()
  reach()
  wait()
  expect(view.result.current.open).toBe(false)
  move()
  wait()
  expect(view.result.current.open).toBe(true)
  reach()
  expect(view.result.current.open).toBe(false)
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

it('opens on keyboard focus only for a card that asks for it', () => {
  const row = setup()
  row.focus()
  row.wait()
  expect(row.view.result.current.open).toBe(false)
  const usage = setup({ onFocusToo: true })
  usage.focus()
  usage.wait()
  expect(usage.view.result.current.open).toBe(true)
  usage.view.unmount()
})

it('stays away while the person types, and says once per visit that the pointer came near', () => {
  const onNear = vi.fn()
  const { view, move, leave, wait } = setup({ onNear })
  const type = (init: KeyboardEventInit) =>
    act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init })))
  move()
  move()
  expect(onNear).toHaveBeenCalledOnce()
  type({ key: 'a' })
  wait()
  expect(view.result.current.open).toBe(false)
  move()
  // A shortcut is not typing.
  type({ key: 'c', metaKey: true })
  wait()
  expect(view.result.current.open).toBe(true)
  leave()
  move()
  expect(onNear).toHaveBeenCalledTimes(2)
  view.unmount()
})

it('never opens while a menu is open anywhere', () => {
  const { view, move, wait } = setup()
  const menu = document.createElement('div')
  menu.setAttribute('role', 'menu')
  document.body.append(menu)
  move()
  wait()
  expect(view.result.current.open).toBe(false)
  menu.remove()
  move()
  wait()
  expect(view.result.current.open).toBe(true)
  view.unmount()
})
