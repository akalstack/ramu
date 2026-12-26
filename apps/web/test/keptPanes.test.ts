import { expect, it } from 'vitest'
import { keepPanes, KEPT_PANES, type KeptPane } from '../src/workspace/keptPanes'

const nothing = () => false
const pane = (key: string, beside = false): KeptPane => ({
  key,
  host: 'local',
  workspace: key,
  taskId: key,
  beside,
})
const visit = (names: string[], holds: (pane: KeptPane) => boolean = nothing) =>
  names.reduce<readonly KeptPane[]>((kept, name) => keepPanes(kept, [pane(name)], holds), [])
const keys = (panes: readonly KeptPane[]) => panes.map((entry) => entry.key)
const many = Array.from({ length: 40 }, (_, n) => `thread-${n}`)

it('keeps only the panes shown last, however many threads were opened', () => {
  const kept = visit(many)
  expect(kept).toHaveLength(KEPT_PANES)
  expect(kept[0]!.key).toBe('thread-39')
  expect(visit([...many, 'thread-35'])).toHaveLength(KEPT_PANES)
})

it('keeps a pane with unsaved edits until they are saved', () => {
  const kept = visit(many, (entry) => entry.key === 'thread-0')
  expect(keys(kept)).toContain('thread-0')
  expect(kept).toHaveLength(KEPT_PANES + 1)
  expect(keys(keepPanes(kept, [pane('next')], nothing))).not.toContain('thread-0')
})

it('changes nothing while the same pane stays on screen', () => {
  const kept = visit(['a', 'b'])
  expect(keepPanes(kept, [pane('b')], nothing)).toBe(kept)
})

it('keeps a chat and the thread open beside it, and moves that thread rather than adding it again', () => {
  const kept = keepPanes(visit(['a', 'b']), [pane('chat'), pane('b', true)], nothing)
  expect(keys(kept)).toEqual(['chat', 'b', 'a'])
  expect(keepPanes(kept, [pane('chat'), pane('b', true)], nothing)).toBe(kept)
  const full = keepPanes(kept, [pane('b')], nothing)
  expect(keys(full)).toEqual(['b', 'chat', 'a'])
  expect(full[0]!.beside).toBe(false)
})

it('drops the pane a thread left when it changed folder, unless a file there has unsaved edits', () => {
  const before = { ...pane('garden'), taskId: 'thread' }
  const after = { ...pane('kitchen'), taskId: 'thread' }
  const kept = keepPanes([], [before], nothing)
  expect(keys(keepPanes(kept, [after], nothing))).toEqual(['kitchen'])
  expect(keys(keepPanes(kept, [after], (entry) => entry.workspace === 'garden'))).toEqual(['kitchen', 'garden'])
})
