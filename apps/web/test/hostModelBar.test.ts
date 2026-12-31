// @vitest-environment jsdom
import { createElement, useContext } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { HostModelBar } from '../src/views/agent/components/HostModelBar'
import { queryClient, retryFailedOn } from '../src/dataQueries'

const state = vi.hoisted(() => ({
  read: vi.fn(),
  bar: vi.fn(),
  app: undefined as unknown,
  hostContext: undefined as unknown,
}))
vi.mock('../src/ipc', () => ({ invokeForQueryOn: state.read }))
vi.mock('../src/workspace/HostProvider', async () => {
  const { createContext, createElement } = await import('react')
  const Host = createContext('here')
  state.hostContext = Host
  return {
    HostProvider: ({ hostId, children }: { hostId: string; children: React.ReactNode }) =>
      createElement(Host.Provider, { value: hostId }, children),
  }
})
vi.mock('../src/settings/AppSettings', () => ({
  AppSettingsOverride: ({ value, children }: { value: unknown; children: React.ReactNode }) => {
    state.app = value
    return children
  },
  useAppSettings: () => ({
    preferences: { fontSize: 13, favoriteModels: ['here'], visibleModels: {}, providerBinaries: { codex: {} } },
    save: vi.fn(),
    reload: vi.fn(),
  }),
}))
vi.mock('../src/models/ModelSets', () => ({ AskerModels: ({ children }: { children: React.ReactNode }) => children }))
vi.mock('../src/models/ModelBar', () => ({
  ModelBar: (props: Record<string, unknown>) => {
    state.bar({ ...props, host: useContext(state.hostContext as React.Context<string>) })
    return createElement('span', null, 'the bar')
  },
}))

const settings = { ...DEFAULT_AGENT_SETTINGS, provider: 'codex' as const, model: 'gpt-5.5', access: 'auto' as const }
const show = () =>
  render(
    createElement(HostModelBar, {
      hostId: 'vps',
      settings,
      onChange: () => {},
      disabled: false,
      fallback: 'Runs gpt-5.5',
    }),
  )

beforeEach(() => {
  state.read.mockReset()
  state.bar.mockReset()
  queryClient.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('shows the plan as text until that host answers, then the model bar on that host', async () => {
  state.read.mockResolvedValue({ ...DEFAULT_APP_PREFERENCES, favoriteModels: ['there'] })
  show()
  expect(screen.getByText('Runs gpt-5.5')).toBeTruthy()
  await screen.findByText('the bar')
  expect(state.read).toHaveBeenCalledExactlyOnceWith('vps', 'settings.app.get')
  // The bar follows the models of the host around it (`useModelSets`).
  expect(state.bar.mock.lastCall![0]).toMatchObject({ settings, settingsHost: 'vps', host: 'vps' })
  // That host's favorites, and no login to pick: its logins are its own.
  expect((state.app as { preferences: object }).preferences).toMatchObject({
    favoriteModels: ['there'],
    providerBinaries: {},
    fontSize: 13,
  })
})

it('leaves the text once a host that failed answers, by itself or when it connects again', async () => {
  vi.useFakeTimers()
  state.read.mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValue(DEFAULT_APP_PREFERENCES)
  show()
  await vi.advanceTimersByTimeAsync(5_000)
  expect(screen.getByText('the bar')).toBeTruthy()
  cleanup()
  queryClient.clear()
  state.read.mockReset().mockRejectedValue(new Error('Connection lost'))
  show()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(screen.getByText('Runs gpt-5.5')).toBeTruthy()
  state.read.mockResolvedValue(DEFAULT_APP_PREFERENCES)
  void retryFailedOn('vps')
  await vi.advanceTimersByTimeAsync(10)
  expect(screen.getByText('the bar')).toBeTruthy()
})
