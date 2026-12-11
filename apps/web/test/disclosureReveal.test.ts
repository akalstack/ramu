import { expect, it } from 'vitest'
import {
  glideStep,
  heightsAround,
  openedBottom,
  REVEAL_PAD_PX,
  revealShift,
} from '../src/views/agent/lib/disclosureReveal'

type Fake = {
  name: string
  parentElement: Fake | null
  children: Fake[]
  top: number
  bottom: number
  getBoundingClientRect(): { top: number; bottom: number }
}

function box(name: string, top: number, bottom: number, children: Fake[] = []): Fake {
  const node: Fake = {
    name,
    parentElement: null,
    children,
    top,
    bottom,
    getBoundingClientRect: () => ({ top: node.top, bottom: node.bottom }),
  }
  for (const child of children) child.parentElement = node
  return node
}

it('moves the view just far enough that the end of what opened shows above the edge', () => {
  // A tool call pressed at the end of a 600px view; its output runs 150px past the edge.
  expect(revealShift(560, 750, 600)).toBe(150 + REVEAL_PAD_PX)
  // Already in view, with room to spare or not: nothing moves, and never upward.
  expect(revealShift(100, 300, 600)).toBe(0)
  expect(revealShift(100, 600 - REVEAL_PAD_PX, 600)).toBe(0)
  expect(revealShift(-40, 300, 600)).toBe(0)
})

it('puts the pressed row at the top when what opened is taller than the view, and never pushes it out', () => {
  // 2000px of output: showing its end would take the row far above the view.
  expect(revealShift(560, 2560, 600)).toBe(560 - REVEAL_PAD_PX)
  // The row is at the top already, or above it: the view stays.
  expect(revealShift(REVEAL_PAD_PX, 2560, 600)).toBe(0)
  expect(revealShift(4, 2560, 600)).toBe(0)
})

it('glides a share of the way each frame, arrives, and goes at once with motion reduced', () => {
  let left = 300
  const first = glideStep(left, 16, false)
  expect(first).toBeGreaterThan(0)
  expect(first).toBeLessThan(left)
  let frames = 0
  while (left > 0 && frames < 120) {
    left -= glideStep(left, 16, false)
    frames++
  }
  expect(left).toBe(0)
  // About a quarter to half a second at 60 frames a second.
  expect(frames).toBeGreaterThan(8)
  expect(frames).toBeLessThan(40)
  expect(glideStep(300, 16, true)).toBe(300)
  expect(glideStep(0, 16, false)).toBe(0)
  // A frame that took no time still moves, so the glide cannot stall.
  expect(glideStep(300, 0, false)).toBe(1)
})

it('finds what a disclosure opened beside it: the part that is new', () => {
  const trigger = box('trigger', 500, 530)
  const group = box('group', 500, 530, [trigger])
  const reply = box('reply', 540, 700)
  const row = box('row', 0, 700, [box('steps', 0, 490), group, reply])
  const before = heightsAround(trigger, row)
  expect(openedBottom(trigger, before)).toBeUndefined()

  const panel = box('panel', 530, 830)
  panel.parentElement = group
  group.children.push(panel)
  group.bottom = 830
  reply.top = 840
  reply.bottom = 1000
  row.bottom = 1000
  // The reply below only moved; the panel is what opened.
  expect(openedBottom(trigger, before)).toBe(830)
})

it('finds a part that was there and grew, such as text shown in full', () => {
  const trigger = box('more', 300, 320)
  const text = box('text', 100, 300)
  const card = box('card', 100, 320, [text, trigger])
  const row = box('row', 100, 320, [card])
  const before = heightsAround(trigger, row)
  text.bottom = 900
  trigger.top = 900
  trigger.bottom = 920
  card.bottom = 920
  row.bottom = 920
  expect(openedBottom(trigger, before)).toBe(900)
})

it('does not look past the transcript row, or far from the disclosure', () => {
  const trigger = box('trigger', 0, 20)
  let node = trigger
  for (let depth = 0; depth < 8; depth++) node = box(`wrap${depth}`, 0, 20, [node])
  const before = heightsAround(trigger, node)
  // Only the outermost wrapper grew: a reply streaming elsewhere in the turn, not what the disclosure opened.
  node.bottom = 500
  expect(openedBottom(trigger, before)).toBeUndefined()

  const inner = box('inner', 0, 20)
  const row = box('row', 0, 20, [inner])
  const list = box('list', 0, 900, [row, box('next', 20, 900)])
  const heights = heightsAround(inner, row)
  expect(heights.has(row)).toBe(true)
  expect(heights.has(list)).toBe(false)
})
