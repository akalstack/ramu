import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { headerNamesHost } from '../src/workspace/headerHost'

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

  it('names the host only where no row under the message box does', () => {
    const started = { status: 'active', executionState: 'done' } as unknown as Parameters<
      typeof headerNamesHost
    >[0]['task']
    expect(headerNamesHost({ starting: false, task: started, viewOnly: false })).toBe(false)
    // A start page has its own host choice.
    expect(headerNamesHost({ starting: true, task: undefined, viewOnly: false })).toBe(false)
    expect(headerNamesHost({ starting: 'chat', task: undefined, viewOnly: true })).toBe(false)
    // A viewer, a thread that never ran and an archived one have no such row.
    expect(headerNamesHost({ starting: false, task: started, viewOnly: true })).toBe(true)
    expect(headerNamesHost({ starting: false, task: { status: 'idle' }, viewOnly: false })).toBe(true)
    expect(headerNamesHost({ starting: false, task: { ...started!, status: 'archived' }, viewOnly: false })).toBe(true)
  })

  it('does not crowd the thread header with the Next waiting control (it floats above the composer)', () => {
    expect(app).not.toContain('NextWaitingButton')
  })

  it('backs the floating header with an opaque surface that fades out below it, so the transcript never shows through', () => {
    const pane = source('workspace/TaskPane.tsx')
    // The bar's own height stays opaque: the fade takes no more than the 16px it reaches past it, and a few of its last.
    expect(pane).toContain('before:h-[calc(var(--pane-bar-h,0px)+16px)]')
    expect(pane).toContain('linear-gradient(to_bottom,var(--surface)_calc(100%-22px),transparent)')
    expect(pane).not.toContain('before:border-b')
  })
})
