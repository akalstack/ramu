import { describe, expect, it } from 'vitest'
import type { Task } from '../src/types/workspace'
import { listOrder, movedTo, placesByHost } from '../src/chat/threadOrder'
import { autoOrder, chatThreadList, chatThreadsUnder } from '../src/chat/threadFold'
import { chatsSection } from '../src/chat/conversations'
import { NO_PROJECT } from '../src/types/workspace'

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
const ids = (tasks: readonly { id: string }[]) => tasks.map((entry) => entry.id)
const rest = { filtering: false, selected: null, moreLive: true, doneOpen: false, moreDone: false }

describe('the person’s own order', () => {
  const threads = [
    task('second', { position: 1, status: 'needs-input' }),
    task('first', { position: 0 }),
    task('older-new', { createdAt: 5 }),
    task('newest', { createdAt: 9 }),
    task('pinned', { position: 7, pinnedAt: 3 }),
  ]

  it('puts pinned first, then what was never placed by newest, then the places', () => {
    expect(ids(listOrder(threads, 'manual'))).toEqual(['pinned', 'newest', 'older-new', 'first', 'second'])
  })

  it('does not move a thread for being active or needing the person', () => {
    expect(ids(chatThreadList(threads, { ...rest, sort: 'manual' }).live)).toEqual([
      'pinned',
      'newest',
      'older-new',
      'first',
      'second',
    ])
    const under = chatThreadsUnder(threads, { ...rest, folded: false, allOpen: true, sort: 'manual' })
    expect(under.live.map((row) => row.task.id)).toEqual(['pinned', 'newest', 'older-new', 'first', 'second'])
  })

  it('leaves automatic order as it was, whatever places are saved', () => {
    expect(ids(chatThreadList(threads, rest).live)[1]).toBe('second')
    expect(chatThreadList(threads, rest)).toEqual(chatThreadList(threads, { ...rest, sort: 'auto' }))
  })

  it('reorders pinned threads among themselves', () => {
    const pinned = [task('a', { pinnedAt: 2, position: 1 }), task('b', { pinnedAt: 1, position: 0 })]
    expect(ids(listOrder(pinned, 'manual'))).toEqual(['b', 'a'])
    expect(ids(listOrder(pinned, 'auto'))).toEqual(['a', 'b'])
  })

  it('moves one row to another’s place and leaves an unknown row alone', () => {
    expect(movedTo(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b'])
    expect(movedTo(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a'])
    expect(movedTo(['a', 'b'], 'x', 'a')).toEqual(['a', 'b'])
  })

  it('gives each host its own threads with places that still merge into the order shown', () => {
    const shown = [{ id: 'a:1' }, { id: 'b:2' }, { id: 'a:3' }]
    expect(
      placesByHost(
        shown,
        (row) => row.id[0]!,
        (row) => row.id.slice(2),
      ),
    ).toEqual(
      new Map([
        [
          'a',
          [
            ['1', 0],
            ['3', 2],
          ],
        ],
        ['b', [['2', 1]]],
      ]),
    )
  })

  it('starts from what automatic order shows: chats, the threads under them, then the rest', () => {
    const chat = (id: string, lastActiveAt: number) =>
      task(id, { projectId: NO_PROJECT, channel: { id: 'ramu-chat', name: 'Chat', inApp: true }, lastActiveAt })
    const tasks = [
      chat('old-chat', 1),
      chat('new-chat', 9),
      task('child', { reportsTo: 'old-chat' }),
      task('calm', { lastActiveAt: 2 }),
      task('asking', { status: 'needs-input', lastActiveAt: 1 }),
    ]
    const section = chatsSection(tasks, () => 'host')
    expect(ids(autoOrder(section.groups, section.rest))).toEqual(['new-chat', 'old-chat', 'child', 'asking', 'calm'])
  })
})
