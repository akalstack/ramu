import { expect, it, vi } from 'vitest'
import type { NetworkStatus, PortHolder } from '@ramu/shared/types'
import { listenErrorText } from '../src/settings/access/ListenError'

vi.mock('../src/i18n', () => ({
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\d)\}/g, (_, key: string) => String(values[key])),
}))

const status = (
  errorHolder: PortHolder | null,
  error = 'EADDRINUSE',
): Pick<NetworkStatus, 'host' | 'port' | 'error' | 'errorHolder'> => ({
  host: '0.0.0.0',
  port: 7788,
  error,
  errorHolder,
})
const ramu = { version: '1.1.0-beta.1', path: '/src/ramu', development: true, olderVersion: true, sameProfile: true }

it('names a development copy of Ramu holding the port and offers to stop it', () => {
  expect(listenErrorText(status({ pid: 20689, name: 'Ramu', ramu, stoppable: true }))).toBe(
    'Port 7788 is held by a development copy of Ramu (1.1.0-beta.1, process 20689) at /src/ramu. Stop it so this Ramu can listen.',
  )
})

it('names an older Ramu, and one it may not stop', () => {
  const older = { ...ramu, development: false, path: '/Applications/Ramu.app' }
  expect(listenErrorText(status({ pid: 5, name: 'Ramu', ramu: older, stoppable: false }))).toBe(
    'Port 7788 is held by an older version of Ramu (1.1.0-beta.1, process 5) at /Applications/Ramu.app. Quit it, or choose another port in Reachable from.',
  )
})

it('suggests another port when another program holds it, or when the holder is unknown', () => {
  expect(listenErrorText(status({ pid: 8, name: 'Docker', ramu: null, stoppable: false }))).toBe(
    'Port 7788 is used by Docker (process 8). Quit it, or choose another port in Reachable from.',
  )
  expect(listenErrorText(status(null))).toMatch(/choose another port in Reachable from/)
  expect(listenErrorText(status(null, 'EADDRNOTAVAIL'))).toBe(
    'Cannot listen on 0.0.0.0:7788 (EADDRNOTAVAIL). Local use still works, and Ramu keeps retrying.',
  )
})
