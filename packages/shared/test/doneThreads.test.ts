import { describe, expect, it } from 'vitest'
import { listedThreads, olderDoneThreads, threadTime } from '../src/doneThreads'

const open = (id: string) => ({ id, status: 'idle', doneAt: null })
const done = (id: string, doneAt: number) => ({ id, status: 'idle', doneAt })
const archived = { id: 'gone', status: 'archived', doneAt: 50 }
const tasks = [open('a'), done('d1', 10), done('d2', 30), done('d3', 20), done('d4', 20), archived, open('b')]

describe('finished threads a page at a time', () => {
  it('lists everything when a device asks without options, as older ones do', () => {
    expect(listedThreads(tasks)).toEqual(tasks)
  })

  it('lists open and archived threads, the newest finished ones and those the device holds', () => {
    expect(listedThreads(tasks, { recentDone: 2 }).map((task) => task.id)).toEqual(['a', 'd2', 'd3', 'gone', 'b'])
    expect(listedThreads(tasks, { recentDone: 2, keep: ['d1'] }).map((task) => task.id)).toEqual([
      'a',
      'd1',
      'd2',
      'd3',
      'gone',
      'b',
    ])
  })

  it('always lists chats, which show in their own section however long ago one was marked done', () => {
    const chat = { ...done('chat', 1), projectId: 'no-project', channel: { id: 'c', name: 'Telegram' } }
    expect(listedThreads([...tasks, chat], { recentDone: 1 }).map((task) => task.id)).toEqual([
      'a',
      'd2',
      'gone',
      'b',
      'chat',
    ])
  })

  it('pages below a cursor, never skipping or repeating one finished at the same moment', () => {
    const first = olderDoneThreads(tasks, { doneAt: 20, id: 'd3' }, 1)
    expect(first.page.map((task) => task.id)).toEqual(['d4'])
    expect(first.remaining).toBe(1)
    const second = olderDoneThreads(tasks, { doneAt: 20, id: 'd4' }, 25)
    expect(second.page.map((task) => task.id)).toEqual(['d1'])
    expect(second.remaining).toBe(0)
  })

  it('counts what is left without reading it', () => {
    expect(olderDoneThreads(tasks, { doneAt: 30, id: 'd2' }, 0)).toEqual({ page: [], remaining: 3 })
    expect(olderDoneThreads(tasks, null, 0)).toEqual({ page: [], remaining: 4 })
  })

  it('says of a done thread when it was marked done, as its list is sorted, and of a chat when it was last active', () => {
    const task = { projectId: 'p', lastActiveAt: 5, doneAt: 90 }
    expect(threadTime(task)).toBe(90)
    expect(threadTime({ ...task, doneAt: null })).toBe(5)
    expect(threadTime({ ...task, projectId: 'no-project', channel: { id: 'c', name: 'Telegram' } })).toBe(5)
  })
})
