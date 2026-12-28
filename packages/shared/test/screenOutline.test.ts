import { describe, expect, it } from 'vitest'
import { outlineChanges, outlineLine, renderOutline, type OutlineNode } from '../src/screenOutline'

const text = (depth: number, name: string): OutlineNode => ({ depth, role: 'text', name })
const list = (count: number): OutlineNode[] => [
  { depth: 0, role: 'main', ref: 1 },
  { depth: 1, role: 'heading 1', name: 'Orders', ref: 2 },
  { depth: 1, role: 'list', ref: 3 },
  ...Array.from({ length: count }, (_, i): OutlineNode[] => [
    { depth: 2, role: 'link', name: `Order ${i}`, ref: 10 + i, url: `/orders/${i}` },
  ]).flat(),
  { depth: 1, role: 'heading 2', name: 'Help', ref: 4 },
  text(1, 'Write to us.'),
  { depth: 1, role: 'heading 3', name: 'By phone', ref: 5 },
  text(1, 'Call us.'),
  { depth: 1, role: 'heading 2', name: 'Terms', ref: 6 },
  text(1, 'Be kind.'),
]

describe('the outline of a screen', () => {
  it('writes one line per part, with its ref, name, state and address', () => {
    expect(outlineLine({ depth: 1, role: 'button', name: 'Pay "now"', ref: 7, states: ['disabled'] })).toBe(
      '  [7] button "Pay \\"now\\"" (disabled)',
    )
    expect(outlineLine({ depth: 0, role: 'select', name: 'Size', ref: 2, options: ['S', 'L'] })).toBe(
      '[2] select "Size" {S | L}',
    )
    // Words of the page can never pass for a control of it.
    expect(outlineLine(text(0, '[7] button "Pay"'))).toBe('- [7] button "Pay"')
  })

  it('shows the first entries of a long list and says how to read the rest', () => {
    const { outline, omitted } = renderOutline(list(100))
    expect(outline).toContain('Order 39')
    expect(outline).not.toContain('Order 40')
    expect(outline).toContain('… 60 more: read with section=3')
    expect(outline).toContain('Be kind.')
    expect(omitted).toBeUndefined()
    expect(renderOutline(list(100), { section: 3 }).outline).toContain('Order 99')
  })

  it('reads one part: a heading with all under it, up to the next of its level', () => {
    expect(
      renderOutline(list(2), { section: 4 })
        .outline.split('\n')
        .map((line) => line.trim()),
    ).toEqual(['[4] heading 2 "Help"', '- Write to us.', '[5] heading 3 "By phone"', '- Call us.'])
    expect(() => renderOutline(list(2), { section: 99 })).toThrow(/ref 99/)
  })

  it('continues where it was cut, without losing or repeating a line', () => {
    const page = Array.from({ length: 900 }, (_, i) => text(0, `Line ${i} ${'x'.repeat(40)}`))
    const seen: string[] = []
    let from: number | undefined
    for (let reads = 0; reads < 10; reads++) {
      const { outline, omitted } = renderOutline(page, from === undefined ? {} : { from })
      expect(outline.length).toBeLessThanOrEqual(16_000)
      seen.push(...outline.split('\n'))
      const next = /from=(\d+)/.exec(omitted?.[0] ?? '')
      if (!next) break
      from = Number(next[1])
    }
    expect(seen).toEqual(page.map((node) => outlineLine(node)))
  })

  it('finds words with the parts they stand in, and says when none has them', () => {
    expect(
      renderOutline(list(100), { find: 'order 77' })
        .outline.split('\n')
        .map((line) => line.trim()),
    ).toEqual(['[1] main', '[2] heading 1 "Orders"', '[3] list', '[87] link "Order 77" → /orders/77'])
    expect(renderOutline(list(2), { find: 'refund' }).outline).toBe('No line has “refund”.')
  })

  it('lists what came and went, and nothing when that is too much', () => {
    const before = list(3)
    const after = [...before, { depth: 0, role: 'dialog', name: 'Sure?', ref: 90, states: ['modal'] }]
    after.splice(3, 1)
    expect(outlineChanges(before, after)).toEqual(['- [10] link "Order 0"', '+ [90] dialog "Sure?" (modal)'])
    expect(outlineChanges(before, before)).toEqual([])
    expect(outlineChanges([], list(300))).toBeNull()
  })
})
