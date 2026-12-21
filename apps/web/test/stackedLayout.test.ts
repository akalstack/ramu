import { describe, expect, it } from 'vitest'
import {
  canDrag,
  draggedShares,
  HEADER_PX,
  MIN_PX,
  sectionHeights,
  sectionLimits,
  type LayoutSection,
} from '../src/components/stacked-layout'

const stack = (changed: Partial<LayoutSection>, all: Partial<LayoutSection>, pad: Partial<LayoutSection>) => [
  { id: 'changed', folded: false, share: 30, ...changed },
  { id: 'all', folded: false, share: 50, ...all },
  { id: 'scratchpad', folded: false, share: 20, bottom: true, ...pad },
]
const folded = { folded: true }

describe('stacked section heights', () => {
  it('rests a folded last section on the bottom edge and gives the rest to the open ones', () => {
    const [changed, all, pad] = sectionHeights(stack({}, {}, folded), 832)
    expect(pad).toBe(HEADER_PX)
    expect([changed, all]).toEqual([300, 500])
  })

  it('shares the room of a folded section between two open ones', () => {
    expect(sectionHeights(stack({}, folded, {}), 832)).toEqual([480, HEADER_PX, 320])
  })

  it('keeps the others at the top and the scratchpad at the bottom with everything folded', () => {
    const all = stack(folded, folded, folded)
    // The section above the scratchpad holds the empty room, so its own heading stays right under the first.
    expect(sectionHeights(all, 800)).toEqual([HEADER_PX, 800 - 2 * HEADER_PX, HEADER_PX])
    expect(sectionLimits(all)[1]).toEqual({ min: HEADER_PX, max: '100%' })
    // Without one that rests at the bottom they all stay at the top.
    expect(sectionHeights(all.slice(0, 2), 800)).toEqual([HEADER_PX, 800 - HEADER_PX])
  })

  it('gives an open section with one line to say just that line', () => {
    expect(sectionHeights(stack({ fit: 28 }, {}, folded), 800)).toEqual([60, 800 - 60 - HEADER_PX, HEADER_PX])
    // Alone, it reaches down to the folded ones, which rest at the bottom.
    expect(sectionHeights(stack({ fit: 28 }, folded, folded), 800)).toEqual([800 - 64, HEADER_PX, HEADER_PX])
  })

  it('keeps every open section usable when one has a tiny share', () => {
    expect(sectionHeights(stack({ share: 1 }, {}, folded), 832)).toEqual([MIN_PX, 800 - MIN_PX, HEADER_PX])
  })
})

it('drags a divider only between open sections, past a folded one', () => {
  const middle = stack({}, folded, {})
  expect([canDrag(middle, 1), canDrag(middle, 2)]).toEqual([true, true])
  const last = stack({}, {}, folded)
  expect([canDrag(last, 1), canDrag(last, 2)]).toEqual([true, false])
})

it('keeps a folded section’s share through a drag, so it opens at the height it had', () => {
  const before = stack({}, {}, folded)
  const shares = draggedShares(before, { changed: 60, all: 36, scratchpad: 4 })
  expect(shares).toEqual({ changed: 50, all: 30, scratchpad: 20 })
  const reopened = before.map((section) => ({ ...section, folded: false, share: shares[section.id]! }))
  expect(sectionHeights(reopened, 1000)[2]).toBe(200)
})
