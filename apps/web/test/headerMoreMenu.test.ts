import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

describe('the menu on the thread’s title', () => {
  it('offers the thread menu’s own actions from the same hook as the list row, drawn with its dialogs', () => {
    const app = source('App.tsx')
    expect(app).toContain('useOpenThreadMenu(task)')
    expect(app).toContain('menu.entries()')
    // Its dialogs (rename, delete, pull requests…) are drawn with it.
    expect(app).toContain('{menu.dialogs}')
    // The conversation runs find, continue and the rest when the menu asks; it adds no entries of its own.
    expect(source('views/agent/components/AgentHeader.tsx')).toContain('useThreadScreen(')
  })
})
