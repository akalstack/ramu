import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))

vi.mock('../src/workspace/computers', () => ({ StatusDot: () => null, statusText: () => '' }))
vi.mock('../src/Menu', () => ({ timeAgo: () => '1m' }))

const { needsYouTab } = await import('../src/needs-you/navigation')
const { ApprovalCard } = await import('../src/components/approval-card')
const { BRIEF_TONE_TEXT, NeedsYouDetail, NeedsYouMark, NeedsYouRow } = await import('../src/needs-you/NeedsYouParts')

describe('Needs you triage', () => {
  it('opens Waiting for any tab saved before Later', () => {
    expect(needsYouTab('later')).toBe('later')
    expect(needsYouTab('learned')).toBe('learned')
    expect(needsYouTab('brief')).toBe('waiting')
    expect(needsYouTab(null)).toBe('waiting')
  })

  it('labels an approval with the keys the inbox binds, and none on Always', () => {
    const html = renderToStaticMarkup(
      createElement(ApprovalCard, {
        question: 'Run a migration?',
        onAllow: () => {},
        onAlways: () => {},
        onDeny: () => {},
        keys: { allow: 'a', always: null, deny: 'd' },
      }),
    )
    const keys = [...html.matchAll(/<kbd[^>]*>([^<]*)<\/kbd>/g)].map((match) => match[1])
    expect(keys).toEqual(['A', 'D'])
    expect(html).toContain('Always in this thread')
  })

  it('keeps the thread card’s own keys by default', () => {
    const html = renderToStaticMarkup(
      createElement(ApprovalCard, { question: 'Run?', onAllow: () => {}, onAlways: () => {}, onDeny: () => {} }),
    )
    // Enter is drawn as an icon, so its key holds an svg rather than text.
    const keys = [...html.matchAll(/<kbd[^>]*>(.*?)<\/kbd>/g)].map((match) => match[1])
    expect(keys.slice(1)).toEqual(['A', 'esc'])
    expect(keys[0]).toMatch(/^<svg/)
  })

  it('draws a row in the detail pane as its step: details and actions, no title or mark', () => {
    const row = createElement(NeedsYouRow, {
      mark: createElement('i', { 'data-mark': '' }),
      title: 'Fix login',
      meta: 'Uncommitted changes',
      actions: createElement('button', null, 'Keep'),
    })
    const detail = renderToStaticMarkup(createElement(NeedsYouDetail.Provider, { value: true }, row))
    expect(detail).toContain('data-triage-step')
    expect(detail).toContain('Uncommitted changes')
    expect(detail).toContain('Keep')
    expect(detail).not.toContain('Fix login')
    expect(detail).not.toContain('data-mark')
    expect(renderToStaticMarkup(row)).toContain('Fix login')
  })

  it('marks what waits on you in the primary accent and keeps its text muted, never the warning yellow', () => {
    const mark = renderToStaticMarkup(createElement(NeedsYouMark, { tone: 'warn', children: 'x' }))
    expect(mark).toContain('--accent-wash')
    expect(mark).not.toContain('need')
    expect(BRIEF_TONE_TEXT.warn).toBe('text-muted-foreground')
  })
})
