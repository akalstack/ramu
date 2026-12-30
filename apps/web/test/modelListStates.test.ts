// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentSettings, type ProviderCatalog } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  host: 'a',
  answers: new Map<string, unknown>(),
  asked: [] as string[],
  visible: {} as Record<string, string[]>,
  listeners: new Map<string, (payload: unknown, from?: string) => void>(),
}))
vi.mock('../src/ipc', () => ({
  invokerFor: (host: string) => async (method: string) => {
    if (method !== 'agent.catalog') return null
    state.asked.push(host)
    const answer = await state.answers.get(host)
    if (answer instanceof Error) throw answer
    return answer ?? []
  },
}))
vi.mock('../src/workspace/HostProvider', async () => {
  const { createContext, createElement, useContext } = await import('react')
  const Host = createContext<string | null>(null)
  return {
    useHost: () => ({ id: useContext(Host) ?? state.host }),
    useHostId: () => useContext(Host) ?? state.host,
    HostProvider: ({ hostId, children }: { hostId: string; children: React.ReactNode }) =>
      createElement(Host.Provider, { value: hostId }, children),
  }
})
vi.mock('../src/Brand', () => ({ BootScreen: () => 'Starting' }))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({
    preferences: { fontSize: 13, favoriteModels: [], visibleModels: state.visible, providerBinaries: {} },
    save: async () => {},
  }),
}))
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: { getItem: () => null, setItem: () => {}, subscribe: () => () => {} },
}))
vi.mock('../src/settings/Usage', () => ({
  useUsage: () => [],
  useAccountUsage: () => [],
  limitLines: () => '',
  resetText: () => '',
}))
vi.mock('../src/settings/modelLimits', () => ({
  useModelLimits: () => ({ provider: () => undefined, model: () => undefined }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/models/AccountPicker', () => ({
  AccountList: () => null,
  AccountRow: () => null,
  useLoginChoices: () => null,
}))

const lists = (id: string, name: string): ProviderCatalog[] => [
  {
    provider: 'codex',
    models: [{ provider: 'codex', id, name, efforts: ['low', 'high'], defaultEffort: 'low', isDefault: true }],
  },
]
const lost = new Error('Connection lost')
const settings: AgentSettings = { ...DEFAULT_AGENT_SETTINGS, provider: 'codex', model: 'gpt-a', effort: 'high' }

let app: () => React.ReactElement
beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  Object.assign(state, { host: 'a', asked: [], visible: {} })
  state.answers.clear()
  state.listeners.clear()
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  Object.assign(window, {
    ramu: {
      hostId: 'a',
      on: (channel: string, listener: (payload: unknown, from?: string) => void) => {
        state.listeners.set(channel, listener)
        return () => state.listeners.delete(channel)
      },
    },
  })
  const { ModelSetsProvider } = await import('../src/models/ModelSets')
  const { ModelBar } = await import('../src/models/ModelBar')
  const { HostProvider } = await import('../src/workspace/HostProvider')
  const bar = (label: string, model: string) =>
    createElement(
      'section',
      { 'aria-label': label },
      createElement(ModelBar, { settings: { ...settings, model }, disabled: false, onChange: () => {} }),
    )
  app = () =>
    createElement(
      ModelSetsProvider,
      null,
      bar('on screen', 'gpt-a'),
      createElement(HostProvider, { hostId: 'b', children: bar('beside', 'gpt-b') }),
    )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const wait = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const menuOf = async (label: string) => {
  fireEvent.click(within(screen.getByLabelText(label)).getByRole('button', { name: 'Model and effort controls' }))
  await wait(50)
}
const effort = () => screen.getByRole('group', { name: 'Effort' })
const connected = (host: string) =>
  act(async () => {
    state.listeners.get('background:connection')!({ connected: true }, host)
    await vi.advanceTimersByTimeAsync(0)
  })

it('says the list could not be read, keeps the effort true, and fills the open menu once the host connects', async () => {
  state.answers.set('a', lost)
  render(app())
  await wait()
  await menuOf('on screen')
  expect(screen.getByText('Couldn’t read this host’s models.')).toBeTruthy()
  expect(screen.queryByText('No matching models')).toBeNull()
  expect(within(effort()).getByText('High')).toBeTruthy()
  expect(within(effort()).queryByText('No effort setting')).toBeNull()
  state.answers.set('a', lists('gpt-a', 'GPT A'))
  await connected('a')
  expect(screen.getByRole('menuitemradio', { name: /GPT A/ })).toBeTruthy()
})

it('reads the list again when Try again is pressed', async () => {
  state.answers.set('a', lost)
  render(app())
  await wait()
  await menuOf('on screen')
  await wait(120_000)
  const before = state.asked.filter((host) => host === 'a').length
  state.answers.set('a', lists('gpt-a', 'GPT A'))
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await wait()
  expect(state.asked.filter((host) => host === 'a')).toHaveLength(before + 1)
  expect(screen.getByRole('menuitemradio', { name: /GPT A/ })).toBeTruthy()
})

it('offers to set up a provider when the host lists no model, and blames the search only for a typed one', async () => {
  const opened = vi.fn()
  window.addEventListener('ramu:settings', (event) => opened((event as CustomEvent).detail.section))
  state.answers.set('a', [{ provider: 'codex', models: [], error: 'Not signed in' }])
  render(app())
  await wait()
  await menuOf('on screen')
  fireEvent.click(screen.getByRole('button', { name: 'Set up a provider' }))
  expect(opened).toHaveBeenCalledWith('providers')
  cleanup()
  state.answers.set('a', lists('gpt-a', 'GPT A'))
  render(app())
  await wait()
  await menuOf('on screen')
  fireEvent.change(screen.getByPlaceholderText('Search models…'), { target: { value: 'zzz' } })
  await wait(50)
  expect(screen.getByText('No matching models')).toBeTruthy()
})

it('says when every model was left out in Choose models', async () => {
  state.visible = { codex: [] }
  state.answers.set('a', lists('other', 'Other'))
  render(app())
  await wait()
  await menuOf('on screen')
  expect(screen.getByText(/Every model here is hidden/)).toBeTruthy()
})

it('gives a thread of another host that host’s own models, and none before it answered', async () => {
  state.answers.set('a', lists('gpt-a', 'GPT A'))
  let answer!: (list: ProviderCatalog[]) => void
  state.answers.set('b', new Promise((resolve) => (answer = resolve)))
  render(app())
  await wait()
  await menuOf('beside')
  expect(screen.getByText('Loading this host’s models…')).toBeTruthy()
  expect(screen.queryByRole('menuitemradio')).toBeNull()
  answer(lists('gpt-b', 'GPT B'))
  await wait()
  expect(screen.getAllByRole('menuitemradio').map((row) => row.textContent)).toEqual([expect.stringContaining('GPT B')])
})

it('keeps names from the last list, and shows none of the last host’s models while the next is unanswered', async () => {
  state.answers.set('a', lists('gpt-a', 'GPT A'))
  const view = render(app())
  await wait()
  const bar = () => screen.getByLabelText('on screen').textContent
  expect(bar()).toContain('GPT A')
  state.answers.set('a', lost)
  await connected('a')
  expect(bar()).toContain('GPT A')
  state.answers.set('c', new Promise(() => {}))
  state.host = 'c'
  view.rerender(app())
  await wait()
  // The shell stays, without another host's list behind it.
  expect(screen.queryByText('Starting')).toBeNull()
  await menuOf('on screen')
  expect(screen.queryByRole('menuitemradio')).toBeNull()
})
