// @vitest-environment jsdom
import { createElement as el } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { RefreshIcon, useAskedFor } from '../src/components/refresh-icon'

let plays = true
beforeEach(() => {
  plays = true
  // jsdom runs no animations; the icon asks whether one is under way.
  Element.prototype.getAnimations = () => (plays ? [{} as Animation] : [])
})
afterEach(cleanup)

const icon = () => document.querySelector('span')!
const turning = () => icon().classList.contains('refresh-turn')
const draw = (busy: boolean) => el(RefreshIcon, { busy })

it('finishes the turn it is on, also when the read is over at once', () => {
  const { rerender } = render(draw(false))
  expect(turning()).toBe(false)
  rerender(draw(true))
  expect(turning()).toBe(true)
  rerender(draw(false))
  expect(turning()).toBe(true)
  fireEvent.animationIteration(icon())
  expect(turning()).toBe(false)
})

it('goes on through whole turns while the read lasts, and through a second press', () => {
  const { rerender } = render(draw(true))
  const drawn = icon()
  fireEvent.animationIteration(icon())
  expect(turning()).toBe(true)
  rerender(draw(false))
  rerender(draw(true))
  fireEvent.animationIteration(icon())
  expect(turning()).toBe(true)
  // The same element with the same class all along, so the turn never starts over.
  expect(icon()).toBe(drawn)
})

it('stops at once where nothing turns', () => {
  plays = false
  const { rerender } = render(draw(true))
  rerender(draw(false))
  expect(turning()).toBe(false)
})

it('is busy only for a read the person asked for', () => {
  let read: ReturnType<typeof useAskedFor> = [false, () => {}]
  const Probe = ({ running }: { running: boolean }) => {
    read = useAskedFor(running)
    return null
  }
  const { rerender } = render(el(Probe, { running: false }))
  rerender(el(Probe, { running: true }))
  expect(read[0]).toBe(false)
  rerender(el(Probe, { running: false }))
  act(() => read[1]())
  rerender(el(Probe, { running: true }))
  expect(read[0]).toBe(true)
  rerender(el(Probe, { running: false }))
  rerender(el(Probe, { running: true }))
  expect(read[0]).toBe(false)
})
