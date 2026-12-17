import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { threadMenu, threadMenuFacts } from '@ramu/shared/chat/threadMenu'

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

describe('the menu on the thread’s title', () => {
  it('offers the thread menu’s own actions from the same hook as the list row, drawn with its dialogs', () => {
    const app = source('App.tsx')
    expect(app).toContain('useOpenThreadMenu(task)')
    expect(app).toContain('titleMenu(menu.entries')
    // Its dialogs (rename, delete, pull requests…) are drawn with it.
    expect(app).toContain('{menu.dialogs}')
    // The conversation adds find, tool calls and continue through the title menu's slot, not a menu of its own.
    expect(source('views/agent/components/AgentHeader.tsx')).toContain('publishTitleMenu(')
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
