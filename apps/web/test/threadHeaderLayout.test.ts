import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

describe('the thread header row', () => {
  const app = source('App.tsx')

  it('centres every item on the row without nudging any of them up', () => {
    expect(app).not.toContain('top-[-1px]')
    expect(app).toContain('[&_.header-center]:items-center')
  })

  it('keeps the host beside its icon and whole, so the title truncates first', () => {
    expect(app).toContain('data-header-host')
    expect(app).toContain('flex h-(--action-size) max-w-40 flex-none items-center')
  })

  it('draws the Next pill at the height of the other header controls', () => {
    expect(source('needs-you/NextWaiting.tsx')).toContain('h-(--action-size) flex-none')
  })

  it('backs the floating header with an opaque surface and a hairline, so the transcript never shows through', () => {
    const pane = source('workspace/TaskPane.tsx')
    expect(pane).toContain('before:bg-surface')
    expect(pane).toContain('before:border-b')
    expect(pane).not.toContain('before:to-transparent')
  })
})
