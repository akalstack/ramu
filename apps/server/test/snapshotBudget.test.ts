import { describe, expect, it } from 'vitest'
import { budgetSnapshot } from '../src/browser/snapshotBudget'

const element = (ref: number) => ({
  ref,
  tag: 'a',
  name: `Link ${ref}`,
  href: `https://site.example/${'p'.repeat(400)}`,
})

describe('a page snapshot an agent reads', () => {
  it('is left alone when small, but for long link addresses', () => {
    const page = { text: 'Hello', elements: [element(1)], truncated: false }
    const result = budgetSnapshot(page) as typeof page
    expect(result.elements[0]!.href.length).toBe(161)
    expect(result).not.toHaveProperty('omitted')
  })

  it('cuts page text before any control, and says what is missing', () => {
    const page = { text: 'word\n'.repeat(8000), elements: Array.from({ length: 50 }, (_, i) => element(i + 1)) }
    const result = budgetSnapshot(page) as { text: string; elements: unknown[]; omitted: string[] }
    expect(JSON.stringify(result).length).toBeLessThan(24_200)
    expect(result.elements).toHaveLength(50)
    expect(result.omitted).toEqual([expect.stringContaining('page text')])
  })

  it('keeps the first controls when even they do not fit', () => {
    const page = { text: 'x'.repeat(100), elements: Array.from({ length: 200 }, (_, i) => element(i + 1)) }
    const result = budgetSnapshot(page, 4000) as { elements: { ref: number; href?: string }[]; omitted: string[] }
    expect(result.elements[0]!.ref).toBe(1)
    expect(result.elements[0]!.href).toBeUndefined()
    expect(result.elements.length).toBeLessThan(200)
    expect(result.omitted.join()).toContain('controls after ref')
  })
})
