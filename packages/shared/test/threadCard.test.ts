import { describe, expect, it } from 'vitest'
import { leadProvider, startedState, startedView, threadModelWords, threadNote } from '../src/chat/threadCard'
import { translate, type TranslationValues } from '../src/i18n'
import type { Task } from '../src/types'

const task = (rest: Partial<Task> = {}) => ({ id: 't', title: 'T', status: 'idle', createdAt: 1, ...rest }) as Task
const say = (text: string, values: Record<string, string> = {}) => text.replace('{0}', values['0'] ?? '')

describe('a started thread’s card', () => {
  it('reads how the thread stands, and a thread at rest never as working', () => {
    expect(startedState({}, task({ status: 'running', executionState: 'running' }))).toMatchObject({
      glyph: 'running',
      label: 'Working',
      tone: 'accent',
    })
    expect(startedState({}, task())).toEqual({ glyph: 'idle', tone: 'muted' })
    expect(startedState({}, task({ doneAt: 2 }))).toMatchObject({ glyph: 'done', tone: 'good' })
    expect(startedState({}, task({ status: 'archived' }))).toMatchObject({ glyph: 'idle', label: 'Archived' })
  })

  it('reads a thread not listed yet as starting, waiting on its host, or failed to start', () => {
    expect(startedState({}, undefined).glyph).toBe('running')
    expect(startedState({ pending: true }, undefined).glyph).toBe('idle')
    expect(startedState({ error: 'No model' }, undefined)).toMatchObject({ glyph: 'failed', tone: 'bad' })
  })

  it('shows the provider leading the thread now, else the one it started on', () => {
    expect(leadProvider({ providers: ['claude-code', 'codex'] }, 'claude-code')).toBe('codex')
    expect(leadProvider(undefined, 'cursor')).toBe('cursor')
    expect(leadProvider(undefined)).toBeUndefined()
  })

  it('names the model beside the mark, or the provider where no model is known', () => {
    expect(threadModelWords({ name: 'Fix', model: 'claude-sonnet-5-5', effort: 'high' }, say)).toContain('High')
    expect(threadModelWords({ name: 'Fix', provider: 'cursor' }, say)).toBe('Grok Build')
  })
})

describe('the line a thread leaves', () => {
  const done = { kind: 'thread-done', taskId: 't', title: 'Fix' } as const

  it('offers Undo while the change holds, and says when it was taken back', () => {
    expect(threadNote(done, task({ doneAt: 2 }))).toEqual({
      kind: 'done',
      text: 'Marked “{0}” done.',
      values: { '0': 'Fix' },
      undoable: true,
    })
    expect(threadNote(done, task())).toMatchObject({ text: 'Kept “{0}” open.', undoable: false })
    expect(threadNote(done, task({ doneAt: 2 }), true).undoable).toBe(false)
    // Archived since, so it is the archive that can be undone, not this line.
    expect(threadNote(done, task({ doneAt: 2, status: 'archived' }))).toMatchObject({
      kind: 'done',
      undoable: false,
      changed: true,
    })
  })

  it('waits for the turn to end when a thread did it to itself', () => {
    expect(threadNote({ ...done, afterTurn: true }, task())).toMatchObject({
      text: 'Marks “{0}” done when this turn ends.',
      undoable: true,
    })
  })
})

describe('startedView', () => {
  const say = (key: string, values?: TranslationValues) => translate('en', key, values)
  const view = (more: Partial<Parameters<typeof startedView>[1] & object> = {}) =>
    startedView({}, task({ executionState: 'idle', ...more }), null, say)

  it('gives each state one plain word, and marks what is still going', () => {
    expect(view({ status: 'running', executionState: 'running' })).toMatchObject({
      phase: 'working',
      status: 'Working',
      ongoing: true,
    })
    expect(view({ status: 'needs-input' })).toMatchObject({ status: 'Needs you', ongoing: true })
    expect(view({ status: 'failed' })).toMatchObject({ status: 'Failed', ongoing: false })
    expect(view()).toMatchObject({ status: 'Finished', ongoing: false })
    expect(startedView({}, undefined, null, say)).toMatchObject({ status: 'Starting', ongoing: true })
  })

  it('shortens a wait to plain words and keeps the whole of it as detail', () => {
    const waiting = view({
      hold: {
        kind: 'room',
        host: 'mac',
        next: true,
        why: 'agents',
        position: 1,
        running: 3,
        limit: 2,
        holders: { agents: [{ taskId: 'a', title: 'Fix login' }], commands: [] },
      },
    })
    expect(waiting).toMatchObject({ status: 'Waiting', reason: 'Waiting for a free slot', ongoing: true })
    expect(waiting.detail).toContain('1 agent working')
  })

  it('still says why on a host that reports no more than a hold on room', () => {
    expect(view({ hold: { kind: 'room', host: 'mac' } })).toMatchObject({
      status: 'Waiting',
      reason: 'Waiting for a free slot',
      detail: 'Waiting for room on this Mac',
    })
  })
})
