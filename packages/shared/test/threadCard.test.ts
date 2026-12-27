import { describe, expect, it } from 'vitest'
import {
  helperRunsOn,
  leadProvider,
  partRunsOn,
  routineRunsOn,
  runsOnText,
  sharedRunsOn,
  startedState,
  startedView,
  switchedFrom,
  threadModelWords,
  threadNote,
  threadRunsOn,
} from '../src/chat/threadCard'
import { translate, type TranslationValues } from '../src/i18n'
import type { AgentSettings, Task } from '../src/types'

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
        why: 'memory',
        position: 1,
      },
    })
    expect(waiting).toMatchObject({ status: 'Waiting', reason: 'Waiting for free memory', ongoing: true })
    expect(waiting.detail).toBe('Next turn waits: low on memory · 1st in line')
  })

  it('still says why on a host that reports no more than a hold on room', () => {
    expect(view({ hold: { kind: 'room', host: 'mac' } })).toMatchObject({
      status: 'Waiting',
      reason: 'Waiting for room',
      detail: 'Waiting for room on this Mac',
    })
  })
})

describe('what a card runs on', () => {
  const settings = (rest: object) =>
    ({ provider: 'claude-code', model: '', effort: null, access: 'full', autoFallback: true, ...rest }) as AgentSettings
  const opus = settings({ model: 'claude-opus-5-6', effort: 'medium' })
  const started = { provider: 'claude-code', model: 'claude-opus-5-6', effort: 'medium' } as const

  it('names the model and effort, and the provider for the pointer and a screen reader', () => {
    const runs = threadRunsOn({ mainSession: { settings: opus } }, started, say)!
    expect(runs).toEqual({ provider: 'claude-code', words: 'Opus 5.6 · Medium' })
    expect(runsOnText(runs)).toBe('Claude · Opus 5.6 · Medium')
    expect(switchedFrom({ mainSession: { settings: opus } }, started, say)).toBe('')
  })

  it('follows a fallback or a change, and says what it switched from', () => {
    const task = { mainSession: { settings: settings({ provider: 'codex', model: 'gpt-5.5', effort: 'high' }) } }
    expect(threadRunsOn(task, started, say)).toEqual({ provider: 'codex', words: 'GPT-5.5 · High' })
    expect(switchedFrom(task, started, say)).toBe('Switched from Opus 5.6 · Medium')
  })

  it('says nothing before the start unless a model was chosen', () => {
    expect(threadRunsOn({ startSettings: settings({}), mainSession: null }, {}, say)).toBeNull()
    expect(threadRunsOn(undefined, { provider: 'codex' }, say)).toBeNull()
    expect(threadRunsOn({ startSettings: opus, mainSession: null }, {}, say)?.words).toBe('Opus 5.6 · Medium')
    // Begun on the provider's own default model: the provider is what it says.
    const begun = threadRunsOn({ mainSession: { settings: settings({}) } }, {}, say)!
    expect(begun.words).toBe('Claude')
    expect(runsOnText(begun)).toBe('Claude')
  })

  it('is said once above a group only when every row runs on the same', () => {
    const one = { provider: 'claude-code', words: 'Opus 5.6' } as const
    expect(sharedRunsOn([one, { ...one }])).toEqual(one)
    expect(sharedRunsOn([one, { ...one, provider: 'cursor' }])).toBeNull()
    expect(sharedRunsOn([one, null])).toBeNull()
    expect(sharedRunsOn([one])).toBeNull()
  })

  it('reads a part from its thread once it runs, and a helper on its thread’s provider', () => {
    const part = { model: 'claude-sonnet-5-6', effort: null }
    expect(partRunsOn(part, undefined, say)?.words).toBe('Sonnet 5.6')
    expect(partRunsOn(part, { mainSession: { settings: opus } }, say)?.words).toBe('Opus 5.6 · Medium')
    expect(partRunsOn({ model: null, effort: null }, undefined, say)).toBeNull()
    expect(helperRunsOn({ model: 'claude-haiku-5-5' }, 'claude-code', say)).toEqual({
      provider: 'claude-code',
      words: 'Haiku 5.5',
    })
    expect(helperRunsOn({}, 'claude-code', say)).toBeNull()
  })

  it('names a routine’s model only when its runs start an agent', () => {
    expect(routineRunsOn({ prompt: 'Check CI', targetTaskId: null, settings: opus }, say)?.words).toBe(
      'Opus 5.6 · Medium',
    )
    expect(routineRunsOn({ prompt: '', targetTaskId: null, settings: opus }, say)).toBeNull()
    expect(routineRunsOn({ prompt: 'Check CI', targetTaskId: 't', settings: opus }, say)).toBeNull()
  })
})
