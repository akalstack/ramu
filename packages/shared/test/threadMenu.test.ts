import { describe, expect, it } from 'vitest'
import { threadMenuActions } from '../src/chat/threadMenu'

const facts = { archived: false, done: false, kept: false, conversation: false, viewOnly: false }

describe('the one thread menu', () => {
  it('lists a thread’s actions in one order on every surface', () => {
    expect(threadMenuActions(facts)).toEqual([
      'copy',
      'rename',
      'rename-ai',
      'pin',
      'pull-requests',
      'schedule',
      'follow',
      'done',
      'archive',
      'report-problem',
      'delete',
    ])
    expect(threadMenuActions({ ...facts, workspace: true, tabOpen: true, conversation: true })).toEqual([
      'copy',
      'rename',
      'rename-workspace',
      'rename-ai',
      'pin',
      'pull-requests',
      'schedule',
      'follow',
      'clear-chat',
      'done',
      'archive',
      'close',
      'report-problem',
      'delete',
    ])
  })

  it('offers Unarchive but not Mark done once archived, and keeps a chat app’s kept thread from going away', () => {
    expect(threadMenuActions({ ...facts, archived: true })).not.toContain('done')
    expect(threadMenuActions({ ...facts, archived: true })).toContain('archive')
    const kept = threadMenuActions({ ...facts, kept: true, conversation: true })
    expect(kept).toContain('clear-chat')
    expect(kept).not.toContain('archive')
    expect(kept).not.toContain('delete')
    expect(kept).not.toContain('done')
  })

  it('gives a view-only device only what it can do: copy, and close the tab', () => {
    expect(threadMenuActions({ ...facts, viewOnly: true })).toEqual(['copy'])
    expect(threadMenuActions({ ...facts, viewOnly: true, tabOpen: true })).toEqual(['copy', 'close'])
  })
})
