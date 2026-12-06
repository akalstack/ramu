import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values?.[key] ?? ''),
  useLanguage: () => 'en',
  currentLanguage: () => 'en',
}))
vi.mock('../src/ipc', () => ({ invokerFor: () => vi.fn(async () => null), ramu: { on: () => () => {} } }))
vi.mock('../src/workspace/identities', () => ({ useIdentities: () => null }))

const { TriggerPresets, presetState } = await import('../src/routines/RoutineOptions')

/** Each preset's row as a person reads it: its label, what it still needs, and its button. */
function rows(markup: string): string[] {
  return [...markup.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map((match) =>
    match[1]!
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
}

describe('trigger presets in the routine editor', () => {
  it('offers Use for connected triggers and folds the ones that need a connector behind one button', () => {
    const markup = renderToStaticMarkup(
      createElement(TriggerPresets, {
        states: { issues: 'ready', github: 'set-up', mail: 'set-up', calendar: 'not-watched', slack: 'set-up' },
        disabled: false,
        onUse: () => {},
      }),
    )
    const list = rows(markup)
    expect(list).toContain('Issue assigned to me Use')
    expect(list).toContain('Nightly dependency check Use')
    expect(list).toContain('PagerDuty incident Use')
    // What needs a connector (or cannot be watched yet) waits behind the fold, so the first choice stays short.
    expect(list.some((row) => row.startsWith('Review requested from me'))).toBe(false)
    expect(list.some((row) => row.startsWith('Before a meeting'))).toBe(false)
    expect(markup).toMatch(/\d+ more triggers need a connector/)
  })

  it('treats a host that has not answered as not set up, except for triggers that need nothing', () => {
    expect(presetState({ needs: 'issues' }, null)).toBe('set-up')
    expect(presetState({ needs: null }, null)).toBe('ready')
  })
})
