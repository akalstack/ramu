// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// What a link opens in Customize opens once: closed, it stays closed, though the place stays mounted while the person
// is elsewhere and is built again on the next visit.

const linear = {
  id: 'b1',
  name: 'linear',
  label: 'Linear',
  description: 'Issues',
  enabled: true,
  slots: [],
  credentials: [],
  mcpConnections: [],
  skills: [],
  accounts: [],
}
const state = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en',
  t: (text: string, values: Record<string, string> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? key),
}))
vi.mock('../src/ipc', () => ({ invokeUncachedOn: (_: string, method: string) => state.invoke(method), ramu: {} }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', invoke: state.invoke }),
  useHostConnection: () => ({ offline: false, connecting: false, name: 'This computer' }),
}))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: () => {} }) }))
vi.mock('../src/workspace/workspace', () => {
  const on = () => () => {}
  return { useHostRuntime: () => ({ on }), useWorkspace: () => ({}) }
})
vi.mock('../src/settings/DevicePermissions', () => ({ useMayUse: () => true, PermissionNeeded: () => null }))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: {} }),
  useOptionalAppSettings: () => ({ preferences: {} }),
}))

const { CustomizePage } = await import('../src/connectors/CustomizePage')
const { addConnector, openToolSettings } = await import('../src/connectors/openToolSettings')
const { ListColumnProvider, SectionMount } = await import('../src/navigation/SectionLayout')

let column: HTMLElement
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
const place = (queries: QueryClient, active: boolean) =>
  createElement(
    QueryClientProvider,
    { client: queries },
    createElement(ListColumnProvider, {
      column,
      children: createElement(SectionMount, { section: 'customize', active, children: createElement(CustomizePage) }),
    }),
  )
const dialog = () => screen.queryByRole('alertdialog')

beforeEach(() => {
  column = document.body.appendChild(document.createElement('div'))
  state.invoke.mockReset()
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'connectors.list') return [linear]
    if (method === 'learning.get') return { skills: [] }
    if (method === 'mcpConnectors.status') return { connections: [], canAdminister: true }
    return []
  })
})
afterEach(() => {
  cleanup()
  column.remove()
})

it('does not open a closed connector again on coming back to Customize', async () => {
  const queries = client()
  const view = render(place(queries, true))
  act(() => openToolSettings('connectors', 'b1'))
  await waitFor(() => expect(dialog()).not.toBeNull())

  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await waitFor(() => expect(dialog()).toBeNull())

  // Leaving and coming back keeps the place mounted and renders it again.
  view.rerender(place(queries, false))
  view.rerender(place(queries, true))
  await act(async () => {})
  expect(dialog()).toBeNull()

  // Another visit of the section, and another of the whole place.
  fireEvent.click(within(column).getByRole('button', { name: /^Browse/ }))
  fireEvent.click(within(column).getByRole('button', { name: /^Connectors/ }))
  await screen.findByText('Issues')
  expect(dialog()).toBeNull()
  view.unmount()
  render(place(queries, true))
  await act(async () => {})
  expect(dialog()).toBeNull()
  expect(document.querySelector('[data-slot^="dialog"]')).toBeNull()
})

it('opens the same connector again when it is asked for again', async () => {
  render(place(client(), true))
  for (let asked = 0; asked < 2; asked++) {
    act(() => openToolSettings('connectors', 'b1'))
    await waitFor(() => expect(dialog()).not.toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(dialog()).toBeNull())
  }
})

it('drops a request still waiting on its list when the person leaves', async () => {
  // Every read of the list waits until the person has left.
  const waiting: ((value: unknown) => void)[] = []
  const answer = state.invoke.getMockImplementation()!
  state.invoke.mockImplementation((method: string) =>
    method === 'connectors.list' ? new Promise((resolve) => waiting.push(resolve)) : answer(method),
  )
  const queries = client()
  const view = render(place(queries, true))
  act(() => addConnector('linear'))
  view.rerender(place(queries, false))
  await act(async () => waiting.forEach((resolve) => resolve([linear])))
  view.rerender(place(queries, true))
  await act(async () => {})
  expect(dialog()).toBeNull()
})

it('says why connectors, servers and plugins cannot be changed from an unencrypted connection', async () => {
  const answer = state.invoke.getMockImplementation()!
  state.invoke.mockImplementation(async (method: string) =>
    method === 'mcpConnectors.status'
      ? { connections: [], canAdminister: false, administerBlock: 'unencrypted' }
      : answer(method),
  )
  render(place(client(), true))
  const note = await screen.findByTestId('change-notice')
  expect(note.textContent).toContain('not encrypted')
})
