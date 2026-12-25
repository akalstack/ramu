import { expect, it } from 'vitest'
import { keepPanes, KEPT_PANES } from '../src/workspace/keptPanes'

const nothing = () => false
const visit = (names: string[], holds: (name: string) => boolean = nothing) =>
  names.reduce<readonly string[]>((kept, name) => keepPanes(kept, name, holds), [])
const many = Array.from({ length: 40 }, (_, n) => `thread-${n}`)

it('keeps only the panes shown last, however many threads were opened', () => {
  const kept = visit(many)
  expect(kept).toHaveLength(KEPT_PANES)
  expect(kept[0]).toBe('thread-39')
  expect(visit([...many, 'thread-35'])).toHaveLength(KEPT_PANES)
})

it('keeps a pane with unsaved edits until they are saved', () => {
  const kept = visit(many, (name) => name === 'thread-0')
  expect(kept).toContain('thread-0')
  expect(kept).toHaveLength(KEPT_PANES + 1)
  expect(keepPanes(kept, 'next', nothing)).not.toContain('thread-0')
})

it('changes nothing while the same pane stays on screen', () => {
  const kept = visit(['a', 'b'])
  expect(keepPanes(kept, 'b', nothing)).toBe(kept)
})
