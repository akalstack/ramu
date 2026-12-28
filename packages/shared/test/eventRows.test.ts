import { describe, expect, it } from 'vitest'
import { withoutSenderOpening } from '../src/chat/eventMarks'
import { foldEventRuns, foldUpdates, type EventFamily } from '../src/chat/eventRuns'
import { goalRunNote } from '../src/chat/goalHistory'
import type { ThreadNoteEvent } from '../src/chat/threadCard'
import { threadNotesView, undoneNotesText, undoThreadNotes } from '../src/chat/threadNotes'
import { translate, type TranslationValues } from '../src/i18n'
import type { Task } from '../src/types'

const say = (text: string, values?: TranslationValues) => translate('en', text, values)
const sayId = (text: string, values?: TranslationValues) => translate('id', text, values)
const done = (taskId: string): ThreadNoteEvent => ({ kind: 'thread-done', taskId, title: `Thread ${taskId}` })
const started = (taskId: string): ThreadNoteEvent => ({ ...done(taskId), kind: 'thread-room-started' })
const archived = (taskId: string): ThreadNoteEvent => ({ ...done(taskId), kind: 'thread-archived' })
const task = (id: string, more: Partial<Task> = {}) =>
  ({ id, title: `Thread ${id}`, status: 'idle', executionState: 'idle', createdAt: 1, doneAt: 2, ...more }) as Task
const among =
  (...tasks: Task[]) =>
  (id: string) => {
    const found = tasks.find((each) => each.id === id)
    return found && { task: found }
  }
const ten = Array.from({ length: 10 }, (_, at) => `t${at}`)

describe('small event rows back to back', () => {
  const family = (item: string): EventFamily | null =>
    item.startsWith('done') ? 'threads' : item.startsWith('goal') ? 'goal' : null
  const shape = (items: string[], hidden?: (item: string) => boolean) =>
    foldEventRuns(items, family, hidden).map((each) => (typeof each === 'string' ? each : each.items))

  it('are one run per family, broken by anything drawn between them', () => {
    expect(shape(['done1', 'done2', 'text', 'done3', 'goal1', 'goal2'])).toEqual([
      ['done1', 'done2'],
      'text',
      ['done3'],
      ['goal1', 'goal2'],
    ])
  })

  it('keep their first item as they grow, and pass over what draws nothing', () => {
    expect(shape(['done1'])).toEqual([['done1']])
    expect(shape(['done1', 'none', 'done2'], (item) => item === 'none')).toEqual([['done1', 'done2'], 'none'])
    expect(shape(['none', 'done1', 'none', 'text'], (item) => item === 'none')).toEqual([
      'none',
      ['done1'],
      'none',
      'text',
    ])
  })
})

describe('lines about threads as one row', () => {
  it('counts one kind, or each kind of a mixed run', () => {
    const view = threadNotesView(ten.map(done), among(...ten.map((id) => task(id))), say)
    expect(view).toMatchObject({ title: '10 threads marked done', mark: 'done', flags: [] })
    expect(view.rows).toHaveLength(10)
    expect(view.rows.every((row) => row.openable && row.undo)).toBe(true)
    const mixed = [started('a'), started('b'), done('c'), archived('d')]
    const tasks = among(task('a'), task('b'), task('c'), task('d', { status: 'archived' }))
    expect(threadNotesView(mixed, tasks, say)).toMatchObject({
      title: '2 threads started, 1 marked done, 1 archived',
      mark: 'started',
    })
    expect(threadNotesView(mixed, tasks, sayId).title).toBe('2 thread dimulai, 1 ditandai selesai, 1 diarsipkan')
  })

  it('says on the closed row that a thread failed or needs the person', () => {
    const tasks = among(
      task('a', { status: 'failed', executionState: 'failed', doneAt: undefined }),
      task('b', { status: 'needs-input', doneAt: undefined }),
      task('c'),
    )
    const view = threadNotesView([started('a'), started('b'), done('c')], tasks, say)
    expect(view.flags).toEqual([
      { text: '1 needs you', tone: 'warn' },
      { text: '1 failed', tone: 'bad' },
    ])
  })

  it('keeps the words of a thread this host no longer has, from a conversation saved before', () => {
    const view = threadNotesView([done('gone'), archived('old')], () => undefined, say)
    expect(view.title).toBe('1 thread marked done, 1 archived')
    expect(view.rows.map((row) => [row.title, row.view.state, row.openable])).toEqual([
      ['Thread gone', 'Marked done', false],
      ['Thread old', 'Archived', false],
    ])
  })
})

describe('Undo all', () => {
  it('takes back what still can be, reading each thread as it is when its turn comes', async () => {
    const tasks = new Map(['a', 'b', 'c', 'd'].map((id) => [id, task(id)]))
    const calls: string[] = []
    const result = await undoThreadNotes(
      ['a', 'b', 'c', 'd'].map(done),
      (id) => ({ task: tasks.get(id)! }),
      async (event) => {
        calls.push(event.taskId)
        if (event.taskId === 'c') throw new Error('host is offline')
        tasks.set(event.taskId, task(event.taskId, { doneAt: undefined }))
        // Archived from elsewhere while the first ones were being taken back.
        tasks.set('b', task('b', { status: 'archived' }))
      },
    )
    expect(calls).toEqual(['a', 'c', 'd'])
    expect(result).toEqual({
      undone: 2,
      left: [{ title: 'Thread b' }, { title: 'Thread c', error: 'host is offline' }],
    })
    expect(undoneNotesText(result, say)).toBe(
      'Undid 2. Changed since, so left as is: Thread b. Could not undo: Thread c (host is offline).',
    )
  })

  it('leaves alone a thread that is already open again', async () => {
    const calls: string[] = []
    const tasks = among(task('a', { doneAt: undefined }), task('b'))
    const result = await undoThreadNotes([done('a'), done('b')], tasks, async (event) => calls.push(event.taskId))
    expect(calls).toEqual(['b'])
    expect(result).toEqual({ undone: 1, left: [] })
  })
})

describe('a message’s preview', () => {
  const title = 'Transcript: group repeated "Marked done" rows'
  it('leaves out an opening that only repeats the sender or a thread id', () => {
    for (const opening of [
      `From "${title}" (thread 1a2b3c4d): `,
      `From “${title}”: `,
      `From ${title} (thread 1a2b3c4d-1000-4000-8000-000000000000), `,
      '(thread 1a2b3c4d): ',
    ])
      expect(withoutSenderOpening(`${opening}your brief overlaps`, title)).toBe('your brief overlaps')
    expect(withoutSenderOpening('From Plan: start now', 'Plan')).toBe('start now')
  })

  it('keeps words that are the message', () => {
    for (const text of ['From now on: use pnpm', 'From the logs, it hangs', 'Thread safety: check it', 'From "Plan":'])
      expect(withoutSenderOpening(text, 'Plan')).toBe(text)
  })
})

it('a goal’s changes read as one, saying when it stopped along the way', () => {
  expect(goalRunNote([{ type: 'resumed' }])).toBeNull()
  expect(goalRunNote([{ type: 'paused' }, { type: 'resumed' }])).toMatchObject({ troubled: false })
  expect(goalRunNote([{ type: 'blocked' }, { type: 'resumed' }])).toMatchObject({
    text: '{0} goal changes, stopped along the way',
    troubled: true,
  })
})

describe('small lines of different kinds', () => {
  const fold = (rows: string[]) =>
    foldUpdates(
      rows,
      (row) => row.startsWith('line'),
      (row) => row === 'hidden',
    ).map((row) => (typeof row === 'string' ? row : row.items))

  it('are one line from three on, whatever draws nothing between them', () => {
    expect(fold(['text', 'line1', 'hidden', 'line2', 'line3', 'card'])).toEqual([
      'text',
      ['line1', 'line2', 'line3'],
      'hidden',
      'card',
    ])
  })

  it('stay as they are when there are two, or something else stands between', () => {
    expect(fold(['line1', 'line2', 'card', 'line3'])).toEqual(['line1', 'line2', 'card', 'line3'])
  })
})
