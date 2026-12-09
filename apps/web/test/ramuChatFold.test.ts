import { describe, expect, it } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { chatThreadList, chatThreadsKey, chatThreadsOpen, unfoldsForThread } from '../src/ramu/chatFold'

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id,
  title: id,
  projectId: 'project',
  status: 'idle',
  mode: 'current',
  workspaceId: null,
  createdAt: 1,
  lastActiveAt: 1000,
  pinnedAt: null,
  executionState: 'idle',
  ...extra,
})

const rest = { query: '', selected: null, moreLive: false, doneOpen: false, moreDone: false }
const ids = (tasks: Task[]) => tasks.map((entry) => entry.id)
const done = (id: string, at: number) => task(id, { doneAt: at, lastActiveAt: at })

describe('folding a chat’s threads', () => {
  it('keeps one stored key per chat, the main chat included', () => {
    expect(chatThreadsKey(null)).toBe('chat-threads:main')
    expect(chatThreadsKey('billing')).toBe('chat-threads:billing')
  })

  it('shows a folded chat’s threads only while the sidebar is filtered', () => {
    expect(chatThreadsOpen(true, '')).toBe(true)
    expect(chatThreadsOpen(false, '')).toBe(false)
    expect(chatThreadsOpen(false, '  ')).toBe(false)
    expect(chatThreadsOpen(false, 'login')).toBe(true)
  })

  it('unfolds a folded chat when one of its threads comes on screen', () => {
    expect(unfoldsForThread(false, 'a', ['a', 'b'])).toBe(true)
    expect(unfoldsForThread(false, 'other', ['a', 'b'])).toBe(false)
    expect(unfoldsForThread(false, null, ['a'])).toBe(false)
    expect(unfoldsForThread(true, 'a', ['a'])).toBe(false)
  })
})

describe('chatThreadList', () => {
  it('lists live work and keeps done threads behind one row', () => {
    const list = chatThreadList(
      [done('old', 10), task('working', { status: 'running' }), task('question', { status: 'needs-input' })],
      rest,
    )
    expect(ids(list.live)).toEqual(['question', 'working'])
    expect(list.doneCount).toBe(1)
    expect(list.doneOpen).toBe(false)
    expect(list.done).toEqual([])
  })

  it('shows a chat with only done threads as just its done row', () => {
    const list = chatThreadList([done('a', 10), done('b', 20)], rest)
    expect(list.live).toEqual([])
    expect(list.doneCount).toBe(2)
    expect(list.done).toEqual([])
  })

  it('opens done threads newest first, five at a time', () => {
    const threads = Array.from({ length: 7 }, (_, index) => done(`d${index}`, index + 1))
    const open = chatThreadList(threads, { ...rest, doneOpen: true })
    expect(ids(open.done)).toEqual(['d6', 'd5', 'd4', 'd3', 'd2'])
    expect(open.doneHidden).toBe(2)
    const all = chatThreadList(threads, { ...rest, doneOpen: true, moreDone: true })
    expect(all.done).toHaveLength(7)
    expect(all.doneHidden).toBe(0)
    expect(all.doneFolds).toBe(true)
  })

  it('caps live threads at five behind Show more', () => {
    const threads = Array.from({ length: 7 }, (_, index) => task(`r${index}`, { status: 'running' }))
    expect(chatThreadList(threads, rest).liveHidden).toBe(2)
    expect(chatThreadList(threads, rest).live).toHaveLength(5)
    const more = chatThreadList(threads, { ...rest, moreLive: true })
    expect(more.live).toHaveLength(7)
    expect(more.liveFolds).toBe(true)
  })

  it('lists every match while filtering, done ones included', () => {
    const list = chatThreadList([done('a', 10), task('b', { status: 'running' })], { ...rest, query: 'x' })
    expect(list.doneOpen).toBe(true)
    expect(ids(list.done)).toEqual(['a'])
    expect(list.liveFolds).toBe(false)
  })

  it('keeps the thread on screen in the list when it is done or far down', () => {
    const threads = Array.from({ length: 7 }, (_, index) => done(`d${index}`, index + 1))
    const list = chatThreadList(threads, { ...rest, selected: 'd0' })
    expect(list.doneOpen).toBe(true)
    expect(ids(list.done)).toContain('d0')
  })

  it('leaves archived threads out', () => {
    const list = chatThreadList([task('gone', { status: 'archived' }), done('a', 1)], rest)
    expect(list.doneCount).toBe(1)
  })
})
