import type { RepositoryBinding } from '@ramu/shared/types'
import { expect, it, vi } from 'vitest'
import { rereadBindings } from '../src/workspace/rereadBindings'

const binding = (repoId: string) => ({ repoId }) as RepositoryBinding

it('asks once more for a removed worktree or thread and then never again, and keeps what could not be read', async () => {
  let held: Record<string, RepositoryBinding[]> = {
    kept: [binding('old')],
    'worktree:gone': [binding('w')],
    deleted: [binding('d')],
    away: [binding('a')],
  }
  const read = vi.fn(async (context: string) => {
    if (context === 'worktree:gone') throw new Error('Unknown isolated workspace')
    if (context === 'deleted') throw new Error('Unknown thread deleted')
    if (context === 'away') throw new Error('Background service socket is not connected')
    return [binding('new')]
  })
  const refresh = () => rereadBindings(Object.keys(held), read, (change) => (held = change(held)))
  await refresh()
  expect(held).toEqual({ kept: [binding('new')], away: [binding('a')] })
  read.mockClear()
  await refresh()
  expect(read.mock.calls.flat()).toEqual(['kept', 'away'])
})
