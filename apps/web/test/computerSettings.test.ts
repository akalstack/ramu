import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ index: 0, status: {} as Record<string, unknown>, invoke: vi.fn() }))
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useState: (initial: unknown) => [initial, vi.fn()],
  useEffect() {},
}))
vi.mock('../src/ipc', () => ({ invokeOn: state.invoke, ramu: { invoke: state.invoke } }))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local' }))
vi.mock('../src/settings/SettingsScope', async () => ({
  SettingsScopeContext: (await import('react')).createContext(null),
  // What the page last read from its host; the status under test stands in for it.
  useRemembered: (name: string, initial: unknown) => [
    name.startsWith('computer.status') ? state.status : initial,
    vi.fn(),
  ],
}))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/components/ui/switch', () => ({
  Switch: (props: Record<string, unknown>) =>
    createElement('input', {
      type: 'checkbox',
      role: 'switch',
      'aria-label': props['aria-label'],
      checked: props.checked,
      disabled: props.disabled,
      readOnly: true,
    }),
}))
import { ComputerSettings } from '../src/settings/ComputerSettings'

beforeEach(() => {
  state.index = 0
  state.status = {
    enabled: false,
    runtime: { available: true, computer: { name: 'Mac' } },
    apps: null,
    appPermissions: null,
    keepAwake: false,
    globalPointer: false,
  }
})
it('has no switch to let agents use the computer, since the thread’s access mode decides', () => {
  const html = renderToStaticMarkup(createElement(ComputerSettings, { hostId: 'local' }))
  expect(html).not.toContain('Let agents use this computer')
  expect(html).not.toContain('role="switch"')
  expect(html).toContain('the way their access mode says')
})
it('uses a switch for pointer drags and an action button for a tested runtime update', () => {
  state.status = {
    ...state.status,
    apps: { available: true },
    appUpdate: { installedVersion: '1.0.0', supportedVersion: '1.1.2', updateAvailable: true, managed: true },
  }
  const html = renderToStaticMarkup(createElement(ComputerSettings, { hostId: 'local' }))
  expect(html).toContain('role="switch" aria-label="Let app drags use your real pointer"')
  expect(html).toContain('Update</button>')
  expect(html).toContain('Update to the tested version 1.1.2')
})

it('shows its own row for a copy Ramu updates by itself, with what is next or the way back', () => {
  const render = (appUpdate: Record<string, unknown>) => {
    state.status = {
      ...state.status,
      apps: { available: true },
      appPermissions: { allGranted: true, accessibilityTrusted: true, screenCaptureGranted: true },
      appUpdate: {
        installedVersion: '1.1.7',
        supportedVersion: '1.1.7',
        updateAvailable: false,
        managed: true,
        automatic: true,
        ...appUpdate,
      },
    }
    return renderToStaticMarkup(createElement(ComputerSettings, { hostId: 'local' }))
  }
  const current = render({ previousVersion: '1.1.2' })
  expect(current).toContain('aria-label="Auto-update Open Computer Use"')
  expect(current).toContain('Go back to {0}</button>')
  const next = render({ supportedVersion: '1.1.8', updateAvailable: true })
  expect(next).toContain('Update to {0}</button>')
  expect(next).toContain('Permissions granted')
  expect(next).not.toContain('Update</button>')
  expect(render({ supportedVersion: '1.1.8', updateAvailable: true, approval: 'macOS asks again' })).toContain(
    'waits for you',
  )
})

it.each([true, false])('offers permission setup while computer access is %s', (available) => {
  state.status = {
    ...state.status,
    apps: { available },
    appPermissions: { allGranted: false, accessibilityTrusted: false, screenCaptureGranted: false },
  }
  const html = renderToStaticMarkup(createElement(ComputerSettings, { hostId: 'local' }))
  expect(html).toContain(available ? 'Set up permissions</button>' : 'Install &amp; set up</button>')
})

it('shows a completed permission state without offering a setup action', () => {
  state.status = {
    ...state.status,
    apps: { available: true },
    appPermissions: { allGranted: true, accessibilityTrusted: true, screenCaptureGranted: true },
  }
  const html = renderToStaticMarkup(createElement(ComputerSettings, { hostId: 'local' }))
  expect(html).toContain('Permissions granted')
  expect(html).not.toContain('Set up permissions')
  expect(html).toContain('disabled=""')
  expect(html).toContain('App control')
})

it('retries an unreadable permission snapshot without offering onboarding', () => {
  state.status = { ...state.status, apps: { available: true }, appPermissions: null }
  const html = renderToStaticMarkup(createElement(ComputerSettings, { hostId: 'local' }))
  expect(html).toContain('Retry permission check</button>')
  expect(html).not.toContain('Set up permissions</button>')
})
