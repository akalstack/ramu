// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createContext, createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import type { AppUpdateStatus } from '@ramu/shared/updates'
import type { Computers } from '@ramu/shared/types'

// Settings › About with another host chosen at the top of the page.

const state = vi.hoisted(() => ({
  computers: null as Computers | null,
  hosts: {} as Record<string, AppUpdateStatus>,
  calls: [] as string[],
  viewOnly: false,
}))

const release = {
  version: '1.1.0-rc.5',
  notesUrl: 'https://github.com/akalstack/ramu/releases/tag/v1.1.0-rc.5',
  publishedAt: '',
  assetUrl: '',
  assetName: 'a.zip',
  size: 1,
  checksumsUrl: '',
}
const status = (currentVersion: string, patch: Partial<AppUpdateStatus> = {}): AppUpdateStatus => ({
  currentVersion,
  phase: 'idle',
  release: null,
  checkedAt: null,
  error: null,
  downloadedBytes: 0,
  ...patch,
})
const answer = async (host: string, method: string) => {
  state.calls.push(`${host} ${method}`)
  if (method === 'updates.status' || method === 'updates.check') return state.hosts[host]
  if (method === 'background.status') return { version: state.hosts[host]!.currentVersion, build: 'b1' }
  if (method === 'updates.apply') return { outcome: 'restarting', version: release.version, message: 'Installing now.' }
  throw new Error(`unexpected ${method}`)
}

vi.mock('../src/ipc', () => ({
  ramu: { invoke: (method: string) => answer('laptop', method), on: () => () => {} },
  bridge: {},
  invokeUncachedOn: (host: string, method: string) => answer(host, method),
  invoke: (method: string) => answer('laptop', method),
  copyText: async () => {},
}))
vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
  useLanguage: () => 'en',
}))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => state.computers }))
// What Settings gives the page: calls made through the page's scope answer for this computer only when it is chosen.
vi.mock('../src/settings/SettingsScope', () => {
  const invoke = (method: string) => answer('laptop', method)
  const on = () => () => {}
  const context = createContext<unknown>(null)
  const none = () => null
  return {
    SettingsScopeContext: context,
    useSettingsInvoke: () => invoke,
    useSettingsEvents: () => on,
    SettingTitleHosts: none,
    SettingsFieldNotice: none,
    SettingsField: ({ children }: { children: unknown }) => children,
  }
})
vi.mock('../src/Brand', () => ({ AnimatedMark: () => null }))
vi.mock('../src/settings/ProblemsSettings', () => ({ ProblemsSettings: () => null }))
vi.mock('../src/settings/accountNames', () => ({ ShowAccountNamesRow: () => null }))
vi.mock('../src/settings/UsageSharing', () => ({
  USAGE_SHARING_TITLE: 'Share usage',
  USAGE_SHARING_HELP: '',
  UsageSharingPreview: () => null,
  useUsageSharingAvailable: () => false,
}))
vi.mock('../src/settings/ToggleRow', () => ({ ToggleRow: () => null }))

const { AboutSettings } = await import('../src/settings/AboutSettings')
const { SettingsScopeContext } = await import('../src/settings/SettingsScope')

const page = () =>
  createElement(
    SettingsScopeContext.Provider,
    { value: { target: 'server', targets: [{ id: 'server', viewOnly: state.viewOnly }] } as never },
    createElement(AboutSettings, { draft: DEFAULT_APP_PREFERENCES, onChange: () => {}, busy: false }),
  )

beforeEach(() => {
  state.calls = []
  state.viewOnly = false
  state.hosts = {
    laptop: status('1.1.0-rc.5'),
    server: status('1.1.0-rc.4', { phase: 'available', release }),
  }
  state.computers = {
    current: 'laptop',
    computers: [
      { id: 'laptop', name: 'Laptop', local: true, status: 'connected', running: 0 },
      { id: 'server', name: 'Server', local: false, status: 'connected', running: 0 },
    ],
  } as unknown as Computers
})
afterEach(cleanup)

it('shows the chosen host’s version and installs its update there', async () => {
  render(page())
  await screen.findByText('Ramu 1.1.0-rc.5 is available')
  expect(screen.getByText('Version 1.1.0-rc.4 on Server · Release candidate')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Update Ramu' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Update Ramu' }))
  await screen.findByText('Installing now.')
  expect(state.calls).toContain('server updates.apply')
  // Nothing about updating was asked of this computer.
  expect(state.calls.filter((call) => /^laptop updates\.(status|check|apply)/.test(call))).toEqual([])
})

it.each([
  ['1.1.0', 'Version 1.1.0'],
  ['1.2.0-alpha.1', 'Version 1.2.0-alpha.1 · Alpha'],
  ['1.2.0-beta.1', 'Version 1.2.0-beta.1 · Beta'],
  ['1.2.0-rc.1', 'Version 1.2.0-rc.1 · Release candidate'],
  ['1.2.0-nightly.1', 'Version 1.2.0-nightly.1'],
])('labels version %s from its own number', async (version, shown) => {
  state.computers = { ...state.computers!, current: 'laptop' }
  state.hosts.server = status(version)
  render(page())
  expect(
    await screen.findByText(
      (_, element) =>
        element?.tagName === 'SPAN' && element.textContent === shown.replace(version, `${version} on Server`),
    ),
  ).toBeTruthy()
})

it('shows no version or label while the version is unknown', async () => {
  state.hosts.server = status('')
  render(page())
  await screen.findByRole('button', { name: 'What’s new' })
  expect(screen.queryByText(/^Version |Alpha|Beta$|Release candidate/)).toBeNull()
})

it('says why a host cannot be updated from here, and how, instead of offering it', async () => {
  state.hosts.server!.remoteUpdate = { blocked: 'npm', npmPackage: '@akalstack/ramu', installsItself: false }
  render(page())
  await screen.findByText(
    'Server runs Ramu from npm. Run npm install --global --allow-scripts=node-pty,esbuild @akalstack/ramu@1.1.0-rc.5 there and restart it.',
  )
  expect(screen.queryByRole('button', { name: 'Update Ramu' })).toBeNull()
  expect(screen.queryByRole('switch', { name: 'Auto-update Ramu' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Check for updates' })).toBeTruthy()
})

it('offers a view-only device no update, and says where to do it', async () => {
  state.viewOnly = true
  render(page())
  await screen.findByText('This device may only view Server. Update Ramu on that host, in Settings → About.')
  expect(screen.queryByRole('button', { name: 'Update Ramu' })).toBeNull()
})
