import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  toasts: [] as { title: string; type?: string; actionProps?: { children: string; onClick: () => void } }[],
  errors: [] as string[],
}))
vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values?.[key] ?? ''),
  useLanguage: () => 'en',
}))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(() => new Promise(() => {})), invokeOn: vi.fn(), ramu: {} }))
vi.mock('../src/Menu', () => ({ Dropdown: () => null }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null, statusText: (text: string) => text }))
vi.mock('@/components/app-toaster', () => ({
  notify: { add: (toast: (typeof state.toasts)[number]) => state.toasts.push(toast) },
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: (text: string) => state.errors.push(text) }))
vi.mock('../src/models/ModelSets', async () => {
  const { recommendedSets } = await import('@ramu/shared/providers/modelDefaults')
  return {
    useModelSets: () => ({ preferences: recommendedSets([]), catalogs: [] }),
    modelStepName: (step: { model: string }) => step.model,
  }
})

const { changeWithUndo } = await import('../src/settings/applyNow')
const { GrantsSettings } = await import('../src/settings/GrantsSettings')
const { SettingHosts } = await import('../src/settings/SettingHosts')
type Scope = import('../src/settings/SettingsScope').SettingsScope
type Host = import('../src/settings/SettingsScope').SettingHost

beforeEach(() => {
  state.toasts = []
  state.errors = []
})

describe('a change saved at once', () => {
  it('offers Undo, which restores the changed setting', async () => {
    let saved = false
    let shown = true
    await changeWithUndo(
      'Matched Browser control on every host',
      async () => {
        saved = true
        return async () => {
          saved = false
        }
      },
      () => {
        shown = false
      },
    )
    expect(saved).toBe(true)
    expect(state.toasts).toHaveLength(1)
    expect(state.toasts[0]!.title).toBe('Matched Browser control on every host')
    expect(state.toasts[0]!.actionProps!.children).toBe('Undo')
    state.toasts[0]!.actionProps!.onClick()
    await vi.waitFor(() => expect(saved).toBe(false))
    expect(shown).toBe(false)
  })

  it('says so when Undo cannot put the setting back', async () => {
    await changeWithUndo('Changed', async () => async () => {
      throw new Error('Host offline')
    })
    state.toasts[0]!.actionProps!.onClick()
    await vi.waitFor(() => expect(state.toasts[1]).toMatchObject({ type: 'error', title: 'Host offline' }))
  })
})

describe('What Ramu can do', () => {
  it('shows each grant with its own switch, and none for the browser, which follows the access mode', () => {
    const html = renderToStaticMarkup(
      createElement(GrantsSettings, {
        draft: { ...DEFAULT_APP_PREFERENCES, threadsStartThreads: false },
        onChange: () => {},
        busy: false,
        onOpen: () => {},
      }),
    )
    expect(html).toContain('What Ramu can do')
    expect(html).toMatch(
      /aria-label="Let threads start threads"[^>]*role="switch"|role="switch"[^>]*aria-label="Let threads start threads"/,
    )
    expect(html).not.toContain('Browser control')
  })

  it('pins what new threads start with above the list, each opening the row that changes it', () => {
    const opened: [string, string][] = []
    const html = renderToStaticMarkup(
      createElement(GrantsSettings, {
        draft: { ...DEFAULT_APP_PREFERENCES, defaultAccess: 'full' },
        onChange: () => {},
        busy: false,
        onOpen: (section, title) => opened.push([section, title]),
      }),
    )
    expect(html.indexOf('New threads start with')).toBeLessThan(html.indexOf('What Ramu can do'))
    expect(html).toContain('Default model')
    expect(html).toContain('Full access')
    // Default access is pinned, not listed a second time among the grants.
    expect(html.split('Default access').length - 1).toBe(1)
  })
})

describe('a setting that differs between linked hosts', () => {
  const host = (id: string, name: string, value: unknown): Host => ({
    id,
    name,
    current: id === 'local',
    state: 'ready',
    value,
    isDefault: value === true,
    schema: { type: 'boolean' },
  })
  const scope = (hosts: Host[], locked = false) =>
    ({
      ready: true,
      primaryId: 'local',
      readOnlyHosts: [],
      hosts: () => hosts,
      differing: () =>
        hosts
          .slice(1)
          .filter((entry) => entry.state === 'ready' && hosts[0]!.state === 'ready' && entry.value !== hosts[0]!.value)
          .map((entry) => ({ id: entry.id, name: entry.name, locked })),
      field: () => ({ schema: { type: 'boolean' }, disabled: false }),
      match: vi.fn(),
      scopeOf: () => 'everywhere',
      pageScope: 'everywhere',
      available: hosts,
      connectedHosts: hosts,
    }) as unknown as Scope

  it('says on how many hosts it differs, with a way to make them all match', () => {
    const html = renderToStaticMarkup(
      createElement(SettingHosts, {
        path: 'threadsStartThreads',
        scope: scope([host('local', 'laptop', true), host('remote', 'home-server', false)]),
      }),
    )
    expect(html).toContain('Differs on 1 host')
    expect(html).toContain('Make all match')
  })

  it('still says a host differs when this device may only read it there, without offering to match', () => {
    const html = renderToStaticMarkup(
      createElement(SettingHosts, {
        path: 'threadsStartThreads',
        scope: scope([host('local', 'laptop', true), host('remote', 'home-server', false)], true),
      }),
    )
    expect(html).toContain('Differs on 1 host')
    expect(html).not.toContain('Make all match')
  })

  it('says nothing when the hosts agree', () => {
    const html = renderToStaticMarkup(
      createElement(SettingHosts, {
        path: 'threadsStartThreads',
        scope: scope([host('local', 'laptop', true), host('remote', 'home-server', true)]),
      }),
    )
    expect(html).not.toContain('Differs on')
    expect(html).not.toContain('Make all match')
  })
})
