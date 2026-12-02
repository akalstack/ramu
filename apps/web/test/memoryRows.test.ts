import { expect, it } from 'vitest'
import type { Memory, MemorySnapshot } from '@ramu/shared/types'
import { memoryRows } from '../src/settings/memoryRows'

const note = (id: string, updatedAt: number, extra: Partial<Memory> = {}): Memory => ({
  id,
  projectId: null,
  kind: 'feedback',
  title: id,
  content: id,
  tags: [],
  importance: 3,
  status: 'active',
  archivedReason: null,
  source: { actor: 'user' },
  createdAt: 1,
  updatedAt,
  lastUsedAt: null,
  useCount: 0,
  expiresAt: null,
  ...extra,
})
const host = (hostId: string, memories: Memory[]) => ({
  hostId,
  projects: [],
  snapshot: { memories, dreamedAt: null, dreaming: false, error: null } satisfies MemorySnapshot,
})

it('lists every host’s notes with their host, this host first', () => {
  const rows = memoryRows([host('linux', [note('build', 1)]), host('mac', [note('style', 1)])], 'mac', true)
  expect(rows.map((row) => [row.hostId, row.memory.id])).toEqual([
    ['mac', 'style'],
    ['linux', 'build'],
  ])
})

it('shows a personal note every host keeps once, at its newest version and on the host holding it', () => {
  const rows = memoryRows(
    [
      host('mac', [note('lang', 1, { kind: 'user', title: 'old' })]),
      host('linux', [
        note('lang', 5, { kind: 'user', title: 'new' }),
        note('lang-project', 1, { kind: 'user', projectId: 'p' }),
      ]),
    ],
    'mac',
    true,
  )
  expect(rows.map((row) => [row.hostId, row.memory.title, !!row.everywhere])).toEqual([
    ['linux', 'new', true],
    ['linux', 'lang-project', false],
  ])
})

it('marks a personal note only some hosts hold as on its host, and keeps one host as it was', () => {
  const rows = memoryRows([host('mac', [note('lang', 1, { kind: 'user' })]), host('linux', [])], 'mac', true)
  expect(rows).toEqual([{ memory: expect.objectContaining({ id: 'lang' }), hostId: 'mac' }])
  expect(memoryRows([host('mac', [note('a', 1, { kind: 'user' })])], 'mac', false)).toEqual([
    { memory: expect.objectContaining({ id: 'a' }), hostId: 'mac' },
  ])
})
