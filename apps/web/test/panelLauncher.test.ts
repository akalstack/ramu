import { describe, expect, it } from 'vitest'
import type { TaskUiState } from '@ramu/shared/types'
import { DEFAULT_PINS, launcherPins, launcherUrl, panelTabs, treeFor } from '../src/workspace/workspaceModel'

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

  it('puts the matching tree beside a file or a change and none beside a terminal or the tree tabs', () => {
    expect(treeFor({ id: 'a', kind: 'file', repoId: 'repo', path: 'a' })).toBe('explorer')
    expect(treeFor({ id: 'd', kind: 'diff', repoId: 'repo', path: 'a', staged: false })).toBe('scm')
    expect(treeFor({ id: 't', kind: 'terminal' })).toBeNull()
    expect(treeFor({ id: 'e', kind: 'explorer' })).toBeNull()
    expect(treeFor({ id: 's', kind: 'scm' })).toBeNull()
    expect(treeFor(null)).toBeNull()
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
