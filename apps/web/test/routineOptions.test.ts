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
  it('offers Use for a connected trigger and Set up, not an error, for one that is not connected', () => {
    const markup = renderToStaticMarkup(
      createElement(TriggerPresets, {
        states: { linear: 'ready', github: 'set-up', mail: 'set-up', calendar: 'not-watched', slack: 'set-up' },
        disabled: false,
        onUse: () => {},
      }),
    )
    const list = rows(markup)
    expect(list).toContain('Linear issue assigned to me Use')
    expect(list).toContain('Review requested from me Needs a GitHub or GitLab sign-in on this host Set up')
    expect(list).toContain('New mail matching… Needs the Google or Microsoft connector with mail on Set up')
    expect(list).toContain('Before a meeting Connected, but this host cannot watch it yet Use')
    expect(list).toContain('Nightly dependency check Use')
    expect(list).toContain('PagerDuty incident Use')
  })

  it('treats a host that has not answered as not set up, except for triggers that need nothing', () => {
    expect(presetState({ needs: 'linear' }, null)).toBe('set-up')
    expect(presetState({ needs: null }, null)).toBe('ready')
  })
})
