import { expect, it } from 'vitest'
import { controllerLabel } from '../src/chat/computerLabels'
import { appControlHelp, runtimeHelp } from '@ramu/shared/computerStatus'

const runtime = { id: 'local', name: 'Mac' }
const target = { id: 'display:main', kind: 'display' as const, name: 'Main display' }
const base = { screen: 'thread-1', target, generation: 1, runtime }

it('names who controls the computer', () => {
  expect(controllerLabel({ ...base, controller: { kind: 'human', deviceId: 'a' }, paused: false })).toBe(
    'You are using it. The agent picks it up again when it needs it and you have stopped.',
  )
  expect(controllerLabel({ ...base, controller: { kind: 'agent', runId: 'r' }, paused: false })).toBe(
    'The agent is using it',
  )
  expect(controllerLabel({ ...base, controller: { kind: 'human', deviceId: 'a' }, paused: true })).toBe(
    'Control paused',
  )
  expect(controllerLabel({ ...base, controller: { kind: 'none' }, paused: false })).toBe('Free to use')
})

it('explains why computer use is unavailable', () => {
  expect(
    runtimeHelp({
      enabled: false,
      runtime: { available: false, reason: 'permission-denied', detail: 'Allow Screen Recording.' },
      apps: null,
      keepAwake: true,
      globalPointer: false,
      appPermissions: null,
    }),
  ).toBe('Allow Screen Recording.')
  expect(
    runtimeHelp({
      enabled: true,
      runtime: { available: true, computer: { id: 'local', name: 'Studio' } },
      apps: null,
      keepAwake: true,
      globalPointer: false,
      appPermissions: null,
    }),
  ).toMatch(/Studio/)
})

const ready = { available: true as const, computer: { id: 'local', name: 'Mac' } }
const status = (patch = {}) => ({
  enabled: true,
  runtime: ready,
  apps: ready,
  keepAwake: true,
  globalPointer: false,
  appPermissions: null,
  ...patch,
})

it('shows the Open Computer Use release only when the host reports it', () => {
  expect(appControlHelp(status({ appVersion: '1.1.2' }))).toMatch(/Open Computer Use 1\.1\.2/)
  expect(appControlHelp(status())).not.toMatch(/Open Computer Use/)
  expect(appControlHelp(status({ apps: { available: false, reason: 'not-installed', detail: 'Install it.' } }))).toBe(
    'Install it.',
  )
  expect(appControlHelp(status({ apps: null }))).toMatch(/not available/)
})

it('distinguishes installed, missing permissions and granted permissions', () => {
  expect(appControlHelp(status())).toContain('Permission status could not be checked')
  expect(
    appControlHelp(
      status({ appPermissions: { allGranted: false, accessibilityTrusted: true, screenCaptureGranted: false } }),
    ),
  ).toContain('Allow Screen Recording')
  expect(
    appControlHelp(
      status({ appPermissions: { allGranted: true, accessibilityTrusted: true, screenCaptureGranted: true } }),
    ),
  ).toContain('Permissions granted')
})
