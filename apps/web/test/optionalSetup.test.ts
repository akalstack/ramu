import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SystemNotificationStatus } from '@ramu/shared/api'
import type { PlatformReadiness, TestDeviceStatus } from '@ramu/shared/testDevices'

const state = vi.hoisted(() => ({
  notifications: {} as Record<string, unknown>,
  computer: {} as Record<string, unknown>,
  devices: {} as Record<string, unknown>,
}))
vi.mock('../src/ipc', () => ({ invokeOn: vi.fn(), ramu: { invoke: vi.fn() } }))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local' }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\d)\}/g, (_, at: string) => values?.[at] ?? ''),
}))
vi.mock('../src/settings/SettingsScope', () => ({ useRemembered: vi.fn() }))
vi.mock('../src/settings/systemNotifications', async (original) => ({
  ...(await original<typeof import('../src/settings/systemNotifications')>()),
  useSystemNotifications: () => state.notifications,
}))
vi.mock('../src/settings/computerSetup', async (original) => ({
  ...(await original<typeof import('../src/settings/computerSetup')>()),
  useComputerSetup: () => state.computer,
}))
vi.mock('../src/settings/testDeviceSetup', async (original) => ({
  ...(await original<typeof import('../src/settings/testDeviceSetup')>()),
  useTestDevices: () => state.devices,
}))
import { OptionalSetup } from '../src/onboarding/OptionalSetup'
import { computerStep, testDeviceStep } from '../src/onboarding/optionalSteps'

type Computer = NonNullable<Parameters<typeof computerStep>[0]>
const MAC = { available: true, computer: { name: 'Mac' } } as Computer['runtime']
const OFF = (reason: string) => ({ available: false, reason }) as Computer['runtime']
const granted = { allGranted: true, accessibilityTrusted: true, screenCaptureGranted: true }
const computer = (over: Partial<Computer> = {}): Computer => ({
  runtime: MAC,
  apps: MAC,
  keepAwake: false,
  globalPointer: false,
  appPermissions: granted,
  ...over,
})
const READY: PlatformReadiness = { ready: true, missing: [] }
const NO_XCODE: PlatformReadiness = {
  ready: false,
  missing: [
    { item: 'xcode', name: 'Xcode', fix: 'Install Xcode.' },
    { item: 'ios-runtime', name: 'iOS Simulator runtime', fix: 'Later.' },
  ],
}
const NO_SDK: PlatformReadiness = {
  ready: false,
  missing: [{ item: 'android-sdk', name: 'Android SDK', fix: 'Install it.' }],
}
const NO_IOS: PlatformReadiness = { ready: false, unsupported: 'iOS Simulators run only on a Mac.', missing: [] }
const devices = (over: Partial<TestDeviceStatus> = {}): TestDeviceStatus => ({
  enabled: true,
  installed: true,
  setupCommand: '',
  ios: READY,
  android: NO_SDK,
  inUse: [],
  waiting: [],
  models: { ios: [], android: [] },
  defaults: { ios: null, android: null },
  keepWarm: false,
  maxRunning: null,
  slim: false,
  ...over,
})

const notify = (status: SystemNotificationStatus | null, over = {}) =>
  (state.notifications = {
    status,
    busy: false,
    tested: false,
    error: '',
    test: vi.fn(),
    openSettings: vi.fn(),
    ...over,
  })
const render = () => renderToStaticMarkup(createElement(OptionalSetup, { hostId: 'local' }))

beforeEach(() => {
  notify(null)
  state.computer = { status: null, error: 'Unknown method', setupStarted: false, oldUpdate: false, busy: false }
  state.devices = { status: null, error: 'Unknown method', settingUp: false, call: vi.fn(), setUp: vi.fn() }
})

it('shows nothing for a host too old to answer, without an error', () => {
  expect(render()).toBe('')
})

describe('notifications', () => {
  it('offers to turn them on before asking, a test once allowed, and the settings when blocked', () => {
    notify({ state: 'unasked', settings: true })
    expect(render()).toContain('Turn on</button>')
    notify({ state: 'allowed', settings: true })
    expect(render()).toContain('aria-label="Ready"')
    expect(render()).toContain('Send test</button>')
    notify({ state: 'blocked', settings: true })
    expect(render()).toContain('Open settings</button>')
    expect(render()).toContain('not letting Ramu notify you')
  })
  it('only offers another test when blocked where no settings page can be opened', () => {
    notify({ state: 'blocked', settings: false })
    expect(render()).toContain('Send test</button>')
    expect(render()).not.toContain('Open settings')
  })
})

describe('computer use', () => {
  it('tells the steps apart', () => {
    expect(computerStep(null, false)).toBe('checking')
    expect(computerStep(null, true)).toBe('hidden')
    expect(computerStep(computer({ runtime: OFF('unsupported'), apps: null }), false)).toBe('hidden')
    expect(computerStep(computer({ apps: null }), false)).toBe('ready')
    expect(computerStep(computer({ runtime: OFF('headless'), apps: null }), false)).toBe('unavailable')
    expect(computerStep(computer({ apps: OFF('not-installed'), appPermissions: null }), false)).toBe('set-up')
    expect(computerStep(computer(), false)).toBe('ready')
    expect(computerStep(computer(), false, true)).toBe('set-up')
  })
  it('names the macOS permission still missing, with the button Settings uses', () => {
    const appPermissions = { allGranted: false, accessibilityTrusted: true, screenCaptureGranted: false }
    state.computer = { ...state.computer, error: '', status: computer({ appPermissions }) }
    expect(render()).toContain('Allow Screen Recording to finish setup.')
    expect(render()).toContain('Set up permissions</button>')
    state.computer = { ...state.computer, status: computer({ apps: OFF('not-installed'), appPermissions: null }) }
    expect(render()).toContain('Install &amp; set up</button>')
  })
})

describe('test devices', () => {
  it('needs one ready platform, and does not mention the other', () => {
    expect(testDeviceStep(devices(), false)).toEqual({ kind: 'ready' })
    expect(testDeviceStep(devices({ enabled: false }), false)).toEqual({ kind: 'turn-on' })
    expect(testDeviceStep(devices({ installed: false }), false)).toEqual({ kind: 'install' })
    state.devices = { ...state.devices, error: null, status: devices() }
    expect(render()).toContain('Ready on iOS')
    expect(render()).not.toContain('Android')
  })
  it('names the next thing to get for each platform the host can run', () => {
    const next = testDeviceStep(devices({ ios: NO_XCODE }), false)
    expect(next).toMatchObject({
      kind: 'missing',
      next: [{ item: { item: 'xcode' } }, { item: { item: 'android-sdk' } }],
    })
    state.devices = { ...state.devices, error: null, status: devices({ ios: NO_XCODE }) }
    expect(render()).toContain('Get Xcode</button>')
    expect(render()).not.toContain('iOS Simulator runtime')
  })
  it('leaves iOS out where it cannot run, and the row where nothing can', () => {
    state.devices = { ...state.devices, error: null, status: devices({ ios: NO_IOS }) }
    expect(render()).toContain('Android SDK')
    expect(render()).not.toContain('iOS')
    expect(testDeviceStep(devices({ ios: NO_IOS, android: NO_IOS, installed: false }), false).kind).toBe('hidden')
    expect(testDeviceStep(null, true).kind).toBe('hidden')
  })
})
