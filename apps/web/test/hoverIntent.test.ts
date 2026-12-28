import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createHoverGroup,
  createHoverIntent,
  HOVER_OPEN_DELAY_MS,
  HOVER_SWITCH_DELAY_MS,
  HOVER_WARM_MS,
  type HoverState,
} from '../src/lib/hoverIntent'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function rows() {
  const group = createHoverGroup()
  const row = () => {
    const seen: HoverState[] = []
    const stop = vi.fn()
    const watch = vi.fn((_interrupt: () => void) => stop)
    const intent = createHoverIntent(group, (state) => seen.push(state), watch)
    return { ...intent, seen, watch, stop, last: () => seen.at(-1) }
  }
  return { first: row(), second: row() }
}
const wait = (ms: number) => vi.advanceTimersByTime(ms)

describe('row hover card timing', () => {
  it('opens only after the pointer rests, counted from its last movement', () => {
    const { first } = rows()
    first.rest()
    wait(HOVER_OPEN_DELAY_MS - 1)
    first.rest()
    wait(HOVER_OPEN_DELAY_MS - 1)
    expect(first.seen).toEqual([])
    wait(1)
    expect(first.seen).toEqual([{ open: true, instant: false }])
  })

  it('never opens for a pointer passing over', () => {
    const { first } = rows()
    first.rest()
    wait(200)
    first.leave()
    wait(HOVER_OPEN_DELAY_MS)
    expect(first.seen).toEqual([])
  })

  it('moves an open card to the next row quickly and without motion', () => {
    const { first, second } = rows()
    first.rest()
    wait(HOVER_OPEN_DELAY_MS)
    first.leave()
    second.rest()
    wait(HOVER_SWITCH_DELAY_MS - 1)
    expect(second.seen).toEqual([])
    wait(1)
    expect(second.last()).toEqual({ open: true, instant: true })
    expect(first.last()).toEqual({ open: false, instant: true })
  })

  it('keeps the open card while the pointer crosses another row on the way into it', () => {
    const { first, second } = rows()
    first.rest()
    wait(HOVER_OPEN_DELAY_MS)
    first.leave()
    second.rest()
    wait(HOVER_SWITCH_DELAY_MS / 2)
    second.leave()
    wait(HOVER_OPEN_DELAY_MS)
    expect(second.seen).toEqual([])
    expect(first.last()).toEqual({ open: true, instant: false })
  })

  it('stays quick shortly after a close, then waits the full delay again', () => {
    const { first, second } = rows()
    first.rest()
    wait(HOVER_OPEN_DELAY_MS)
    first.close()
    second.rest()
    wait(HOVER_SWITCH_DELAY_MS)
    expect(second.last()?.open).toBe(true)
    second.close()
    wait(HOVER_WARM_MS)
    first.seen.length = 0
    first.rest()
    wait(HOVER_OPEN_DELAY_MS - 1)
    expect(first.seen).toEqual([])
    wait(1)
    expect(first.last()).toEqual({ open: true, instant: false })
  })

  it('opens on the next row at once after a close, and not while something else has the person’s attention', () => {
    const { first, second } = rows()
    first.rest()
    wait(HOVER_OPEN_DELAY_MS)
    first.close()
    expect(first.last()).toEqual({ open: false, instant: true })
    second.rest()
    wait(0)
    expect(second.last()).toEqual({ open: true, instant: true })

    let menu = true
    const seen: HoverState[] = []
    const row = createHoverIntent(
      createHoverGroup(),
      (state) => seen.push(state),
      undefined,
      () => !menu,
    )
    row.rest()
    wait(HOVER_OPEN_DELAY_MS)
    expect(seen).toEqual([])
    menu = false
    row.rest()
    wait(HOVER_OPEN_DELAY_MS)
    expect(seen).toEqual([{ open: true, instant: false }])
  })

  it('stays away after a press until the pointer leaves the row', () => {
    const { first } = rows()
    first.rest()
    first.dismiss()
    first.rest()
    wait(HOVER_OPEN_DELAY_MS * 2)
    expect(first.seen).toEqual([])
    first.leave()
    first.rest()
    wait(HOVER_OPEN_DELAY_MS)
    expect(first.last()?.open).toBe(true)
  })

  it('goes at once on a press or a scroll, and the next one waits the full delay', () => {
    for (const put of ['dismiss', 'interrupt'] as const) {
      const { first, second } = rows()
      first.rest()
      wait(HOVER_OPEN_DELAY_MS)
      first[put]()
      expect(first.last()).toEqual({ open: false, instant: true })
      second.rest()
      wait(HOVER_OPEN_DELAY_MS - 1)
      expect(second.seen).toEqual([])
    }
  })

  it('watches for scrolling only while it waits or is open', () => {
    const { first } = rows()
    first.rest()
    first.rest()
    expect(first.watch).toHaveBeenCalledTimes(1)
    wait(HOVER_OPEN_DELAY_MS)
    expect(first.stop).not.toHaveBeenCalled()
    // What watch reports puts the card away.
    first.watch.mock.calls[0]![0]()
    expect(first.last()?.open).toBe(false)
    expect(first.stop).toHaveBeenCalledTimes(1)
  })
})
