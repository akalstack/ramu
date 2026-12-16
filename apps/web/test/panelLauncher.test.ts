import { describe, expect, it } from 'vitest'
import type { TaskUiState } from '@ramu/shared/types'
import { DEFAULT_PINS, launcherPins, launcherUrl, panelTabs, threadsOf, treeFor } from '../src/workspace/workspaceModel'

describe('the panel tab strip', () => {
  it('shows one tab for a split terminal group beside the other tabs', () => {
    const state: TaskUiState = {
      views: [
        { id: 'chat', kind: 'agent', sessionId: 's' },
        { id: 'one', kind: 'terminal' },
        { id: 'two', kind: 'terminal' },
        { id: 'other', kind: 'terminal' },
        { id: 'a', kind: 'file', repoId: 'repo', path: 'a' },
      ],
      activeViewId: 'a',
      terminalGroups: [{ id: 'one', terminalIds: ['one', 'two'], layout: 'vertical' }],
    }
    expect(panelTabs(state).map((view) => view.id)).toEqual(['one', 'other', 'a'])
  })

  it('puts the matching tree beside a file or a change and none beside a terminal', () => {
    expect(treeFor({ id: 'a', kind: 'file', repoId: 'repo', path: 'a' }, 'scm')).toBe('explorer')
    expect(treeFor({ id: 'd', kind: 'diff', repoId: 'repo', path: 'a', staged: false }, 'explorer')).toBe('scm')
    expect(treeFor({ id: 't', kind: 'terminal' }, 'explorer')).toBeNull()
    expect(treeFor(null, 'explorer')).toBe('explorer')
    expect(treeFor({ id: 't', kind: 'terminal' }, 'search')).toBe('search')
  })
})

describe('the New tab page', () => {
  it('opens only text that is clearly an address', () => {
    expect(launcherUrl('https://example.com/a')).toBe('https://example.com/a')
    expect(launcherUrl(' localhost:5173/x ')).toBe('http://localhost:5173/x')
    expect(launcherUrl('example.com')).toBe('https://example.com')
    expect(launcherUrl('App.tsx:12')).toBeNull()
    expect(launcherUrl('retry orders')).toBeNull()
    expect(launcherUrl('')).toBeNull()
  })

  it('keeps a saved pin choice and falls back when it cannot be read', () => {
    expect(launcherPins(null)).toEqual(DEFAULT_PINS)
    expect(launcherPins('not json')).toEqual(DEFAULT_PINS)
    expect(launcherPins('{}')).toEqual(DEFAULT_PINS)
    expect(launcherPins('["device","files","gone"]')).toEqual(['files', 'device'])
    expect(launcherPins('[]')).toEqual([])
  })
})

describe('the threads a chat leads', () => {
  it('counts those it started or follows, and theirs, leaving out archived and unrelated ones', () => {
    const task = (id: string, extra: object = {}) => ({ id, status: 'idle' as const, ...extra })
    const tasks = [
      task('grandchild', { startedFrom: { taskId: 'started' } }),
      task('started', { startedFrom: { taskId: 'chat' } }),
      task('followed', { reportsTo: 'chat' }),
      task('gone', { reportsTo: 'chat', status: 'archived' }),
      task('other'),
    ]
    expect(
      threadsOf('chat', tasks)
        .map((entry) => entry.id)
        .sort(),
    ).toEqual(['followed', 'grandchild', 'started'])
  })
})
