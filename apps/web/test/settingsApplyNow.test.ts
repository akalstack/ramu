import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import type { SettingSchema } from '@ramu/shared/settingsCompatibility'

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

const { appliesAtOnce, changeWithUndo, changedTitle } = await import('../src/settings/applyNow')
const { GrantsSettings } = await import('../src/settings/GrantsSettings')
const { SettingHosts } = await import('../src/settings/SettingHosts')
type Scope = import('../src/settings/SettingsScope').SettingsScope
type Host = import('../src/settings/SettingsScope').SettingHost

beforeEach(() => {
  state.toasts = []
  state.errors = []
})

describe('a setting change applies at once', () => {
  it('applies switches and choices at once, and leaves typed values for Save', () => {
    const at = (path: string, schema: SettingSchema) => appliesAtOnce(path, schema)
    expect(at('browserControl', { type: 'boolean' })).toBe(true)
    expect(at('defaultAccess', { type: 'string', enum: ['edits', 'auto', 'full'] })).toBe(true)
    expect(at('morningBrief', { type: 'string', pattern: '^off|..:..$' })).toBe(true)
    expect(at('notifications.muted', { type: 'array', items: { type: 'string', enum: ['done'] } })).toBe(true)
    expect(at('commitInstructions', { type: 'string', maxLength: 4000 })).toBe(false)
    expect(at('fontSize', { type: 'number' })).toBe(false)
    expect(at('$models', { type: 'object' })).toBe(false)
  })

  it('offers Undo, which restores the changed setting', async () => {
    let saved = false
    let shown = true
    await changeWithUndo(
      changedTitle(['threadsStartThreads']),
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
    expect(state.toasts[0]!.title).toBe('Let threads start threads changed')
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
  it('shows Browser control with its own switch, so turning it on is one step', () => {
    const html = renderToStaticMarkup(
      createElement(GrantsSettings, {
        draft: { ...DEFAULT_APP_PREFERENCES, browserControl: false },
        onChange: () => {},
        busy: false,
        onOpen: () => {},
      }),
    )
    expect(html).toContain('What Ramu can do')
    expect(html).toMatch(
      /aria-label="Browser control"[^>]*role="switch"|role="switch"[^>]*aria-label="Browser control"/,
    )
    expect(html).toContain('Let threads start threads')
    expect(html).toContain('Morning brief')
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
    }) as unknown as Scope

  it('says Different on ‹host› with a way to match it', () => {
    const html = renderToStaticMarkup(
      createElement(SettingHosts, {
        path: 'browserControl',
        scope: scope([host('local', 'laptop', true), host('remote', 'home-server', false)]),
      }),
    )
    expect(html).toContain('Different on home-server')
    expect(html).toContain('Match')
    expect(html).toContain('Use laptop’s value on every host')
  })

  it('still says where a host differs when this device may only read it there, without offering Match', () => {
    const html = renderToStaticMarkup(
      createElement(SettingHosts, {
        path: 'browserControl',
        scope: scope([host('local', 'laptop', true), host('remote', 'home-server', false)], true),
      }),
    )
    expect(html).toContain('Different on home-server')
    expect(html).not.toContain('Match')
  })

  it('says nothing when the hosts agree', () => {
    const html = renderToStaticMarkup(
      createElement(SettingHosts, {
        path: 'browserControl',
        scope: scope([host('local', 'laptop', true), host('remote', 'home-server', true)]),
      }),
    )
    expect(html).not.toContain('Different on')
    expect(html).not.toContain('Match')
  })
})
