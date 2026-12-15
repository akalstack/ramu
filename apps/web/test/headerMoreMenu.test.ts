import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { threadMenu, threadMenuFacts } from '@ramu/shared/chat/threadMenu'

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

describe('the thread header’s More actions menu', () => {
  it('offers the thread menu’s own actions, the ones the phone’s thread menu has, from the same hook as the list row', () => {
    const header = source('views/agent/components/AgentHeader.tsx')
    expect(header).toContain('useOpenThreadMenu(task)')
    expect(header).toMatch(/\.\.\.thread,/)
    // Its dialogs (rename, delete, pull requests…) are drawn with it.
    expect(header).toContain('{menu.dialogs}')
    // The right-click menu of the header uses the same hook, so the two cannot drift apart.
    expect(source('App.tsx')).toContain('useOpenThreadMenu(task)')
  })

  it('draws every action the shared menu names for a thread on a desktop', () => {
    const task = { projectId: 'p1', status: 'idle' as const, doneAt: null, pinnedAt: null }
    const actions = threadMenu(threadMenuFacts(task, { viewOnly: false, tabOpen: true })).flat()
    expect(actions.map((entry) => entry.action)).toEqual([
      'rename',
      'pin',
      'copy',
      'pull-requests',
      'schedule',
      'follow',
      'done',
      'archive',
      'close',
      'report-problem',
      'delete',
    ])
  })
})
