import { describe, expect, it } from 'vitest'
import { chooseThread, type ReuseCandidate, type ReuseRequest } from '../src/threadReuse'

const now = 1_800_000_000_000
const thread = (fields: Partial<ReuseCandidate> = {}): ReuseCandidate => ({
  taskId: 't1',
  state: 'resting',
  provider: 'claude-code',
  readOnly: false,
  subject: null,
  contextPercent: 20,
  lastActivityAt: now - 60 * 60_000,
  cacheUntil: null,
  unsavedWork: false,
  ...fields,
})
const ask = (fields: Partial<ReuseRequest> = {}): ReuseRequest => ({
  choice: 'auto',
  provider: 'claude-code',
  readOnly: false,
  subject: null,
  now,
  ...fields,
})

describe('choosing between an existing thread and a new one', () => {
  it('starts fresh for an unrelated run whose thread went cold', () => {
    expect(chooseThread(thread(), ask())).toEqual({ reuse: false, why: 'stale' })
    expect(chooseThread(null, ask())).toEqual({ reuse: false, why: 'none' })
  })

  it('continues the same subject, waiting behind a busy thread', () => {
    const busy = thread({ subject: 'pr:491', state: 'running' })
    expect(chooseThread(busy, ask({ subject: 'pr:491' }))).toEqual({
      reuse: true,
      taskId: 't1',
      queue: true,
      why: 'same-subject',
    })
    expect(chooseThread(busy, ask({ subject: 'pr:492' }))).toMatchObject({ reuse: false, why: 'busy' })
  })

  it('picks up unfinished work, and reuses a thread whose prompt cache is still warm', () => {
    expect(chooseThread(thread({ state: 'needs-input' }), ask())).toMatchObject({ reuse: true, why: 'unfinished' })
    expect(chooseThread(thread({ unsavedWork: true }), ask())).toMatchObject({ reuse: true, why: 'unfinished' })
    expect(chooseThread(thread({ state: 'failed', lastActivityAt: now }), ask())).toMatchObject({ why: 'failed' })
    expect(chooseThread(thread({ lastActivityAt: now - 60_000 }), ask())).toMatchObject({
      reuse: true,
      why: 'cache-warm',
    })
    expect(chooseThread(thread({ cacheUntil: now + 30 * 60_000 }), ask())).toMatchObject({ why: 'cache-warm' })
  })

  it('starts fresh when the thread is nearly full, on another provider, differs in access or is gone', () => {
    const warm = { lastActivityAt: now - 60_000 }
    expect(chooseThread(thread({ ...warm, contextPercent: 75 }), ask())).toMatchObject({ why: 'context-full' })
    expect(chooseThread(thread({ ...warm, provider: 'codex' }), ask())).toMatchObject({ why: 'other-provider' })
    expect(chooseThread(thread({ ...warm, readOnly: true }), ask())).toMatchObject({ why: 'access-differs' })
    expect(chooseThread(thread({ state: 'archived' }), ask({ choice: 'same' }))).toMatchObject({ why: 'gone' })
  })

  it('never carries one subject into another, even while warm', () => {
    const other = thread({ subject: 'issue:1', lastActivityAt: now - 60_000 })
    expect(chooseThread(other, ask({ subject: 'issue:2' }))).toMatchObject({ reuse: false })
  })

  it('follows an explicit choice', () => {
    expect(chooseThread(thread({ state: 'running' }), ask({ choice: 'same' }))).toMatchObject({
      reuse: true,
      queue: true,
      why: 'asked-same',
    })
    expect(chooseThread(thread({ lastActivityAt: now }), ask({ choice: 'new' }))).toMatchObject({ why: 'asked-new' })
  })
})
