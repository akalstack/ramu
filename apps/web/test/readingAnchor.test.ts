import { expect, it } from 'vitest'
import { anchorShift, readingNode } from '../src/views/agent/lib/readingAnchor'

type Fake = {
  name: string
  children: Fake[]
  scrollHeight: number
  clientHeight: number
  getBoundingClientRect(): { top: number; bottom: number }
}

const box = (name: string, top: number, bottom: number, children: Fake[] = [], scrolls = false): Fake => ({
  name,
  children,
  scrollHeight: scrolls ? 900 : bottom - top,
  clientHeight: bottom - top,
  getBoundingClientRect: () => ({ top, bottom }),
})

it('anchors on the deepest element under the top of the view, inside the turn being read', () => {
  // A whole turn is one row: its work steps above, then the reply's paragraphs.
  const turn = box('turn', -400, 600, [
    box('steps', -400, -100),
    box('reply', -80, 600, [box('p1', -80, 40), box('p2', 60, 200)]),
  ])
  expect(readingNode([turn], 0)?.name).toBe('p1')
  // The paragraph's top is past the edge; the next one starting below it is a steadier mark once the edge passes p1.
  expect(readingNode([turn], 50)?.name).toBe('p2')
})

it('does not enter a box that scrolls by itself, whose lines move as it follows its own end', () => {
  const output = box('output', -50, 210, [box('line', -900, 300)], true)
  const turn = box('turn', -200, 400, [output])
  expect(readingNode([turn], 0)?.name).toBe('output')
})

it('takes the first row below the view top when none spans it, and ignores rows above or not drawn', () => {
  const rows = [box('above', -500, -10), box('later', 300, 500), box('next', 20, 280), box('parked', -1e7, -1e7)]
  expect(readingNode(rows, 0)?.name).toBe('next')
  expect(readingNode([box('above', -500, -10)], 0)).toBeUndefined()
})

it('moves the view by how far what is read moved, and not for rounding', () => {
  expect(anchorShift(120, 180)).toBe(60)
  expect(anchorShift(120, 40)).toBe(-80)
  expect(anchorShift(120, 120.3)).toBe(0)
})

it('keeps the words being read still when steps above them in the same turn fold away', () => {
  // Places in the page; on screen each is its place less the scroll. The reader is in the reply, under the steps.
  const page = { scrollTop: 700, steps: 300 }
  const placed = (name: string, top: () => number, height: () => number, children: Fake[] = []): Fake => ({
    name,
    children,
    get scrollHeight() {
      return height()
    },
    get clientHeight() {
      return height()
    },
    getBoundingClientRect: () => ({ top: top() - page.scrollTop, bottom: top() + height() - page.scrollTop }),
  })
  const steps = placed(
    'steps',
    () => 200,
    () => page.steps,
  )
  const reply = placed(
    'reply',
    () => 200 + page.steps,
    () => 900,
  )
  const turn = placed(
    'turn',
    () => 200,
    () => page.steps + 900,
    [steps, reply],
  )
  const node = readingNode([turn], 0)!
  expect(node.name).toBe('reply')
  const was = node.getBoundingClientRect().top
  // The turn ends and its steps fold into "Worked for" above the reader: the reply moves up by their height.
  page.steps = 0
  const shift = anchorShift(was, node.getBoundingClientRect().top)
  expect(shift).toBe(-300)
  page.scrollTop += shift
  expect(node.getBoundingClientRect().top).toBe(was)
})
