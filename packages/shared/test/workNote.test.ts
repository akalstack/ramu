import { describe, expect, it } from 'vitest'
import { WORK_NOTE_LIMIT, WORK_NOTE_RULE, workNote } from '../src/chat/workNote'
import type { Task } from '../src/types/workspace'

const HOUR = 60 * 60 * 1000

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id,
  title: `Work ${id}`,
  projectId: 'project',
  status: 'idle',
  mode: 'current',
  workspaceId: null,
  createdAt: 1,
  lastActiveAt: 10 * HOUR,
  pinnedAt: null,
  executionState: 'idle',
  ...extra,
})

describe('workNote', () => {
  it('lists open work most urgent first, with its id, state, branch and pull request, then the rule', () => {
    const note = workNote([
      task('a', { branch: 'fix-login' }),
      task('b', { status: 'running', executionState: 'running' }),
      task('c', { status: 'archived' }),
      task('d', { doneAt: 5 }),
    ])!
    const lines = note.split('\n')
    expect(lines[0]).toBe('<ramu-work-note>')
    expect(lines[2]).toBe('- "Work b" (threadId b) · Running')
    expect(lines[3]).toBe('- "Work a" (threadId a) · Finished · branch fix-login')
    expect(note).not.toContain('threadId c')
    expect(note).not.toContain('threadId d')
    expect(lines.at(-2)).toBe(WORK_NOTE_RULE)
    expect(lines.at(-1)).toBe('</ramu-work-note>')
  })

  it('names a thread queued for a host slot, or not started yet, as queued rather than finished', () => {
    const note = workNote([
      task('a', { executionState: undefined, hold: { kind: 'room', host: 'mac', why: 'agents', position: 2 } }),
      task('b', { executionState: undefined }),
      task('c', { hold: { kind: 'room', host: 'mac', next: true, why: 'agents', position: 1 } }),
      task('d'),
    ])!
    expect(note).toContain('(threadId a) · Queued, waiting for a host slot')
    expect(note).toContain('(threadId b) · Queued, not started yet')
    expect(note).toContain('(threadId c) · Queued, waiting for a host slot')
    expect(note).toContain('(threadId d) · Finished')
  })

  it('names at most eight threads and counts the rest', () => {
    const note = workNote(Array.from({ length: 11 }, (_, i) => task(String(i), { lastActiveAt: i })))!
    expect(note.match(/threadId/g)).toHaveLength(WORK_NOTE_LIMIT)
    expect(note).toContain('…and 3 more; thread_list shows them.')
  })

  it('is left out when nothing is open', () => {
    expect(workNote([])).toBeNull()
    expect(workNote([task('x', { status: 'archived' })])).toBeNull()
  })
})
