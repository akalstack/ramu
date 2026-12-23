// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SettingEdit, SettingsSnapshot } from '@ramu/shared/settingsCompatibility'
import type { Computers } from '@ramu/shared/types'

// The "Every host / one host" menu under an every-host page's title, rendered with the scope Settings gives it.

const state = vi.hoisted(() => ({
  computers: null as Computers | null,
  values: {} as Record<string, Record<string, unknown>>,
  patches: [] as { host: string; edits: SettingEdit[] }[],
}))
const snapshot = (host: string): SettingsSnapshot => ({
  protocol: 1,
  settings: Object.entries(state.values[host] ?? {}).map(([path, value]) => ({
    path,
    value,
    schema: { type: 'boolean' },
    agentMayChange: true,
  })),
  preferences: state.values[host] as unknown as SettingsSnapshot['preferences'],
})
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => state.computers,
  StatusDot: () => null,
  statusText: () => 'Offline',
}))
vi.mock('../src/ipc', () => ({
  ramu: { on: () => () => {} },
  invokeOn: () => Promise.reject(new Error('not answered')),
  invoke: async (method: string, host: string, edits?: SettingEdit[]) => {
    if (method === 'settings.app.snapshot') return snapshot('laptop')
    if (method === 'computers.settings.get') return snapshot(host)
    if (method === 'computers.settings.patch') {
      state.patches.push({ host, edits: edits! })
      for (const edit of edits!) state.values[host]![edit.path] = edit.value
      return snapshot(host)
    }
    if (method === 'computers.list') return state.computers
    throw new Error(`unexpected ${method}`)
  },
}))
// The account row at the foot of the menu reads the Ramu account; it has no part in where changes go.
vi.mock('../src/settings/AccountProfile', () => ({ SettingsAccountRow: () => null }))
// Asks the host for a permission; no host here lacks one.
vi.mock('../src/settings/DevicePermissions', () => ({ PermissionNeeded: () => null }))

const { SettingsGroupTitle } = await import('../src/components/settings-row')
const { SettingsPage } = await import('../src/settings/SettingsPage')
const { SettingsScopeContext, SettingTitleHosts, useSettingsScope } = await import('../src/settings/SettingsScope')
const { rememberHostSettings } = await import('../src/settings/settingsLastKnown')
const { holdSettingWrites, heldSettings } = await import('../src/settings/settingsQueue')

const host = (id: string, name: string, status = 'connected') => ({ id, name, status, local: id === 'laptop' })
const LAST_READ = new Date('2026-12-10T09:30:00').getTime()

beforeEach(() => {
  localStorage.clear()
  state.patches = []
  state.values = {
    laptop: { threadsStartThreads: false },
    server: { threadsStartThreads: true },
    mini: { threadsStartThreads: true },
  }
  state.computers = {
    current: 'laptop',
    scope: 'laptop',
    computers: [host('laptop', 'Laptop'), host('server', 'Server'), host('mini', 'Ahmads-mini', 'disconnected')],
  } as unknown as Computers
  // What this device last read from the mini before it went offline.
  rememberHostSettings('mini', snapshot('mini'), LAST_READ)
})
afterEach(cleanup)

/** Settings opened on an every-host page, as the panel composes it: the page, its scope and one row. */
function Settings() {
  const [pageHost, setPageHost] = useState<string | undefined>()
  const scope = useSettingsScope('workflows', undefined, pageHost)
  const row = createElement(
    'div',
    { 'data-testid': 'row' },
    createElement('span', null, `Editing ${scope.single ? scope.target : 'every host'}`),
    createElement(
      'span',
      null,
      `Start threads: ${scope.editable ? String(scope.preferences.threadsStartThreads) : '?'}`,
    ),
    createElement(SettingTitleHosts, { path: 'threadsStartThreads' }),
  )
  return createElement(
    SettingsScopeContext.Provider,
    { value: scope },
    createElement(SettingsPage, {
      section: 'workflows',
      onSection: () => {},
      busy: false,
      changes: 0,
      error: null,
      onCommit: () => {},
      onClose: () => {},
      onPageHost: setPageHost,
      children: row,
    }),
  )
}

const ProviderFallback = () =>
  createElement(
    'div',
    null,
    createElement(SettingsGroupTitle, null, 'Another section'),
    createElement(
      'div',
      { 'data-found-section': '', 'data-testid': 'section' },
      createElement(SettingsGroupTitle, null, 'Provider fallback'),
      createElement('p', null, 'The rows'),
    ),
  )

const chooser = () => screen.findByRole('button', { name: 'Host these settings apply to' })
async function choose(name: string) {
  fireEvent.click(await chooser())
  const menu = await screen.findByRole('menu')
  const item = within(menu)
    .getAllByRole('menuitemradio')
    .find((entry) => entry.textContent === name || entry.textContent === `${name}Offline`)!
  // The menu acts on a pointer press and release, as a person's click gives it.
  fireEvent.pointerDown(item)
  fireEvent.mouseDown(item)
  fireEvent.pointerUp(item)
  fireEvent.mouseUp(item)
  fireEvent.click(item)
}

it('lists every host, offline ones included, under Every host', async () => {
  render(createElement(Settings))
  expect(await chooser()).toHaveProperty('textContent', 'Every host')
  fireEvent.click(await chooser())
  const menu = await screen.findByRole('menu')
  expect(
    within(menu)
      .getAllByRole('menuitemradio')
      .map((item) => item.textContent),
  ).toEqual(['Every host', 'Laptop', 'Server', 'Ahmads-miniOffline'])
})

// The page body is drawn again while a newly chosen host loads, so each check reads the row anew.
const row = () => screen.queryByTestId('row')?.textContent ?? ''

it('edits the one host chosen, and every host again when that is chosen', async () => {
  render(createElement(Settings))
  await waitFor(() => expect(row()).toContain('Editing every host'))
  await choose('Server')
  await waitFor(() => expect(row()).toContain('Editing server'))
  await waitFor(() => expect(row()).toContain('Start threads: true'))
  expect(screen.getByRole('status').textContent).toContain('Changes apply only to Server.')
  expect((await chooser()).textContent).toBe('Server')
  await choose('Every host')
  await waitFor(() => expect(row()).toContain('Editing every host'))
})

it('shows an offline host’s last-known values, with what waits for it and a way to discard it', async () => {
  holdSettingWrites([{ host: 'mini', path: 'threadsStartThreads', value: false, at: LAST_READ + 1, before: true }])
  render(createElement(Settings))
  await choose('Ahmads-mini')
  await waitFor(() => expect(row()).toContain('Editing mini'))
  // The values it last reported, with the change held for it on top.
  await waitFor(() => expect(row()).toContain('Start threads: false'))
  expect(screen.getByRole('status').textContent).toContain('Last known values, from ')
  expect(screen.getByRole('status').textContent).not.toContain('offline')
  expect(row()).toContain('Will apply when Ahmads-mini connects')
  fireEvent.click(within(screen.getByTestId('row')).getByRole('button', { name: 'Discard' }))
  await waitFor(() => expect(row()).toContain('Start threads: true'))
  expect(row()).not.toContain('Will apply when')
  expect(heldSettings('mini')).toEqual([])
  expect(state.patches).toEqual([])
})

/** Settings following the sidebar's host, as the panel composes it. */
function FollowingHost() {
  const [chosen, setChosen] = useState<string | undefined>()
  const scope = useSettingsScope('identities', chosen)
  return createElement(
    SettingsScopeContext.Provider,
    { value: scope },
    createElement(SettingsPage, {
      section: 'identities',
      onSection: () => {},
      busy: false,
      changes: 0,
      error: null,
      onCommit: () => {},
      onClose: () => {},
      onHost: setChosen,
      children: createElement('div', { 'data-testid': 'row' }, `Editing ${scope.target}`),
    }),
  )
}

it('says once that the host is down and lets the person choose another', async () => {
  state.computers = { ...state.computers!, scope: 'mini' }
  render(createElement(FollowingHost))
  const notice = await screen.findByText("Ahmads-mini is not reachable, so its settings can't be shown.")
  expect(screen.getAllByRole('status')).toEqual([notice.parentElement])
  expect(document.body.textContent).not.toContain('This host is offline')
  // Nothing is chosen for the person.
  expect(screen.queryByTestId('row')).toBeNull()
  fireEvent.click(within(notice.parentElement!).getByRole('button', { name: 'Choose another host' }))
  const item = within(await screen.findByRole('menu')).getByText('Server')
  fireEvent.pointerDown(item)
  fireEvent.mouseDown(item)
  fireEvent.pointerUp(item)
  fireEvent.mouseUp(item)
  fireEvent.click(item)
  await waitFor(() => expect(row()).toBe('Editing server'))
})

it('lights the whole Provider fallback section when a limit’s Set up fallback opens it', async () => {
  Element.prototype.scrollIntoView = vi.fn()
  render(
    createElement(SettingsPage, {
      section: 'models',
      target: { title: 'Provider fallback' },
      onSection: () => {},
      busy: false,
      changes: 0,
      error: null,
      onCommit: () => {},
      onClose: () => {},
      children: createElement(ProviderFallback),
    }),
  )
  const section = screen.getByTestId('section')
  await waitFor(() => expect(section.classList.contains('found-flash')).toBe(true), { timeout: 3000 })
  expect(screen.getByText('Another section').classList.contains('found-flash')).toBe(false)
})
