import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

describe('the menu on the thread’s title', () => {
  it('offers the thread menu’s own actions from the same hook as the list row, drawn with its dialogs', () => {
    // The window's title and the one beside a chat are one component.
    const title = source('workspace/ThreadTitle.tsx')
    expect(source('App.tsx')).toContain("from './workspace/ThreadTitle'")
    expect(title).toContain('useOpenThreadMenu(task)')
    expect(title).toContain('menu.entries()')
    // Its dialogs (rename, delete, pull requests…) are drawn with it.
    expect(title).toContain('{menu.dialogs}')
    // The conversation runs find, continue and the rest when the menu asks; it adds no entries of its own.
    expect(source('views/agent/components/AgentHeader.tsx')).toContain('useThreadScreen(')
  })
})
