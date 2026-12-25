import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AGENT_POINTER_MS, agentPointer, aimAt, PointerHold, type AgentPointer } from '../src/agentPointer'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('names the same place whatever the scale of the picture it was measured on', () => {
  const place = { x: 0.25, y: 0.5 }
  for (const scale of [0.5, 1, 1.25, 2, 3])
    expect(aimAt([{ x: 200 * scale, y: 300 * scale }], { width: 800 * scale, height: 600 * scale })).toEqual(place)
  expect(aimAt([{ x: 1, y: 1 }], { width: 0, height: 0 })).toBeNull()
})

it('never shows a place outside the picture', () => {
  expect(agentPointer({ x: 1.2, y: 0.5 })).toBeNull()
  expect(agentPointer({ x: Number.NaN, y: 0.5 })).toBeNull()
  expect(agentPointer({ x: 0.5, y: 0.5, from: { x: -0.1, y: 0 } })).toBeNull()
})

it('goes away once the agent has not acted for a while, and stays while it types there', () => {
  const seen: (AgentPointer | null)[] = []
  const hold = new PointerHold((pointer) => seen.push(pointer))
  hold.show(agentPointer({ x: 0.1, y: 0.1 }))
  vi.advanceTimersByTime(AGENT_POINTER_MS - 1)
  hold.keep()
  vi.advanceTimersByTime(AGENT_POINTER_MS - 1)
  expect(hold.current).not.toBeNull()
  vi.advanceTimersByTime(1)
  expect(hold.current).toBeNull()
  hold.clear()
  hold.keep()
  expect(seen).toHaveLength(2)
  expect(vi.getTimerCount()).toBe(0)
})
