// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CARET_REST_MS, installRestingCaret } from '../src/lib/restingCaret'

let stop: () => void
let field: HTMLTextAreaElement
beforeEach(() => {
  vi.useFakeTimers()
  field = document.body.appendChild(document.createElement('textarea'))
  field.focus()
  stop = installRestingCaret()
})
afterEach(() => {
  stop()
  field.remove()
  vi.useRealTimers()
})
const rests = () => field.hasAttribute('data-caret-rests')

it('lets the caret rest once nothing is typed for a while, and wakes it at the next key', () => {
  vi.advanceTimersByTime(CARET_REST_MS - 1)
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
  vi.advanceTimersByTime(CARET_REST_MS - 1)
  expect(rests()).toBe(false)
  vi.advanceTimersByTime(1)
  expect(rests()).toBe(true)
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }))
  expect(rests()).toBe(false)
})

it('leaves no field resting that lost the focus', () => {
  vi.advanceTimersByTime(CARET_REST_MS)
  const other = document.body.appendChild(document.createElement('input'))
  other.focus()
  expect(rests()).toBe(false)
  other.remove()
})
