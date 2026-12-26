import { describe, expect, it } from 'vitest'
import {
  AUTONOMY_POLICY,
  EVERY_REPOSITORY,
  autonomyTier,
  cleanAutonomy,
  cleanOverrides,
  overrideChoices,
  overridesFor,
  stricterThanDefault,
} from '../src/autonomy'

describe('autonomy policy', () => {
  it('lists each tool once', () => {
    const tools = AUTONOMY_POLICY.flatMap((group) => group.tools)
    expect(new Set(tools).size).toBe(tools.length)
  })

  it('runs the thread’s own work by itself, shows Undo for lasting changes and asks for what reaches out', () => {
    expect(autonomyTier('thread_start')).toBe('automatic')
    expect(autonomyTier('delegate')).toBe('automatic')
    expect(autonomyTier('delegate_cancel')).toBe('automatic')
    expect(autonomyTier('background_terminal_launch')).toBe('automatic')
    expect(autonomyTier('routine_create')).toBe('undo')
    expect(autonomyTier('pull_request_open')).toBe('undo')
    expect(autonomyTier('pull_request_merge')).toBe('ask')
    expect(autonomyTier('not_a_tool')).toBe('ask')
  })

  it('asks before words reach other people on pull requests, from either side, and before deleting a comment', () => {
    for (const tool of [
      'pull_request_comment',
      'pull_request_reply',
      'pull_request_review',
      'review_reply',
      'draft_review',
    ])
      expect(autonomyTier(tool)).toBe('ask')
    expect(autonomyTier('pull_request_edit_comment', { commentId: 'c', delete: true })).toBe('ask')
    expect(autonomyTier('pull_request_reply', {}, { people: 'automatic' })).toBe('ask')
  })

  it('asks for force', () => {
    expect(autonomyTier('storage_free', { force: true })).toBe('ask')
  })

  it('lets a project ask more, or drop Undo, but never loosen what always asks', () => {
    expect(autonomyTier('thread_start', {}, { threads: 'ask' })).toBe('ask')
    expect(stricterThanDefault('thread_start', {}, { threads: 'ask' })).toBe(true)
    expect(autonomyTier('routine_create', {}, { routines: 'automatic' })).toBe('automatic')
    expect(stricterThanDefault('routine_create', {}, { routines: 'automatic' })).toBe(false)
    expect(autonomyTier('pull_request_merge', {}, { merges: 'automatic' })).toBe('ask')
    expect(overrideChoices('merges')).toEqual(['ask'])
    expect(overrideChoices('threads')).toEqual(['automatic', 'undo', 'ask'])
  })

  it('keeps only valid overrides that differ from the table', () => {
    expect(
      cleanOverrides({ threads: 'ask', merges: 'automatic', memory: 'automatic', nope: 'ask', ci: 'sometimes' }),
    ).toEqual({
      threads: 'ask',
    })
    expect(cleanOverrides(null)).toEqual({})
  })

  it('takes the choices for every repository, and one repository’s own over them', () => {
    const saved = cleanAutonomy({
      [EVERY_REPOSITORY]: { threads: 'ask', memory: 'ask', merges: 'automatic' },
      web: { threads: 'automatic', memory: 'ask' },
      api: { memory: 'ask' },
    })
    // Going back to the table's own tier is a choice while the default differs; repeating the default is none.
    expect(saved).toEqual({ [EVERY_REPOSITORY]: { threads: 'ask', memory: 'ask' }, web: { threads: 'automatic' } })
    expect(autonomyTier('thread_start', {}, overridesFor(saved, 'web'))).toBe('automatic')
    expect(autonomyTier('thread_start', {}, overridesFor(saved, 'api'))).toBe('ask')
    expect(autonomyTier('thread_start', {}, overridesFor(saved, null))).toBe('ask')
    expect(autonomyTier('pull_request_merge', {}, overridesFor(saved, 'web'))).toBe('ask')
    expect(overridesFor(undefined, 'web')).toEqual({})
  })
})
