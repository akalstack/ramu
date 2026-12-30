import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { routineStarts } from '@ramu/shared/routineStarts'
import { BUILT_IN_ROUTINE_TEMPLATES } from '@ramu/shared/routineTemplates'

vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values?.[key] ?? ''),
  useLanguage: () => 'en',
  currentLanguage: () => 'en',
}))
vi.mock('../src/ipc', () => ({ invokerFor: () => vi.fn(async () => null), ramu: { on: () => () => {} } }))
vi.mock('../src/workspace/identities', () => ({ useIdentities: () => null }))

const { TemplatePicker } = await import('../src/routines/RoutineTemplates')

const starts = routineStarts(BUILT_IN_ROUTINE_TEMPLATES)

/** The open picker's rows as a person reads them: the name, its button and what it still needs. */
function rows(markup: string): string[] {
  return [...markup.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map((match) =>
    match[1]!
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
}

const picker = (open: boolean, selected: string | null = null) =>
  renderToStaticMarkup(
    createElement(TemplatePicker, {
      starts,
      states: { issues: 'ready', github: 'set-up', mail: 'set-up', calendar: 'not-watched', slack: 'set-up' },
      connected: [],
      selected,
      hostId: 'local',
      open,
      disabled: false,
      onOpenChange: () => {},
      onPick: () => {},
    }),
  )

describe('the template picker in the routine form', () => {
  it('starts on Blank with a few usable templates beside it', () => {
    const markup = picker(false)
    expect(markup).toMatch(/aria-pressed="true"[^>]*>Blank</)
    expect(markup).toContain('Issue assigned to me')
    expect(markup).not.toContain('Review requested from me')
    expect(rows(markup)).toEqual([])
  })
  it('keeps a chosen template beside Blank even when it is not one of the first', () => {
    expect(picker(false, 'pagerduty-incident')).toContain('PagerDuty incident')
  })
  it('lists usable templates first, and offers to connect what the others are missing', () => {
    const list = rows(picker(true))
    expect(list[0]).toBe('Issue assigned to me Use')
    expect(list).toContain('Review requested from me Connect GitHub or GitLab Use')
    expect(list.find((row) => row.startsWith('Before a meeting'))).toContain('cannot watch it yet')
    expect(list.find((row) => row.startsWith('Daily Jira worklog'))).toContain('Connect Jira')
    expect(list.findIndex((row) => row.startsWith('Daily Jira'))).toBeGreaterThan(
      list.findIndex((row) => row.startsWith('PagerDuty')),
    )
  })
})
