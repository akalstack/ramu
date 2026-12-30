// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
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
  formatCount: (count: number) => String(count),
  t: (text: string, values: Record<string, string> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? key),
}))
vi.mock('../src/ipc', () => ({ invokeUncachedOn: (_: string, method: string) => state.invoke(method), ramu: {} }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', invoke: state.invoke }),
  useHostId: () => 'local',
  useHostConnection: () => ({ offline: false, connecting: false, name: 'This computer' }),
}))
vi.mock('../src/workspace/HostContent', () => ({ HostContent: ({ children }: { children: ReactNode }) => children }))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({ activeHost: 'local', select: () => {} }),
}))
vi.mock('../src/workspace/workspace', () => {
  const on = () => () => {}
  return { useHostRuntime: () => ({ on }), useWorkspace: () => ({}), onHostEvent: on }
})
vi.mock('../src/settings/DevicePermissions', () => ({ useMayUse: () => true, PermissionNeeded: () => null }))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: {} }),
  useOptionalAppSettings: () => ({ preferences: {} }),
}))

const { CustomizePage } = await import('../src/connectors/CustomizePage')
const { addConnector, openToolSettings } = await import('../src/connectors/openToolSettings')
const { SectionMount } = await import('../src/navigation/SectionLayout')

// The page's width, as the window would give it, and the way to say it changed.
let width = 1200
const observers = new Set<() => void>()
const resizeTo = (next: number) =>
  act(() => {
    width = next
    observers.forEach((notify) => notify())
  })
const sections = () => within(screen.getByRole('navigation', { name: 'Customize' }))
const tabs = () => within(screen.getByRole('group', { name: 'Customize' }))
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
const place = (queries: QueryClient, active: boolean) =>
  createElement(
    QueryClientProvider,
    { client: queries },
    createElement(SectionMount, { section: 'customize', active, children: createElement(CustomizePage) }),
  )
const dialog = () => screen.queryByRole('alertdialog')

beforeEach(() => {
  width = 1200
  observers.clear()
  localStorage.clear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly notify: () => void
      constructor(callback: ResizeObserverCallback) {
        this.notify = () => callback([], this as never)
      }
      observe() {
        observers.add(this.notify)
      }
      unobserve() {}
      disconnect() {
        observers.delete(this.notify)
      }
    },
  )
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
  state.invoke.mockReset()
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'connectors.list') return [linear]
    if (method === 'memory.get') return { memories: [], dreamedAt: null, dreaming: false, error: null }
    if (method === 'learning.get') return { skills: [] }
    if (method === 'mcpConnectors.status') return { connections: [], canAdminister: true }
    return []
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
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
  fireEvent.click(sections().getByRole('button', { name: /^Browse/ }))
  fireEvent.click(sections().getByRole('button', { name: /^Connectors/ }))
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

it('lists its sections with their counts in a column beside the content', async () => {
  render(place(client(), true))
  const connectors = await sections().findByRole('button', { name: /^Connectors\s*1$/ })
  expect(
    sections()
      .getAllByRole('button')
      .map((row) => row.textContent?.replace(/\d+$/, '')),
  ).toEqual(['Browse', 'Connectors', 'MCP servers', 'Skills', 'Memory'])
  fireEvent.click(connectors)
  expect(connectors.getAttribute('aria-current')).toBe('true')
  await screen.findByText('Issues')
  expect(screen.getByRole('separator', { name: 'Resize Customize sections' })).toBeTruthy()
  expect(screen.queryByRole('group', { name: 'Customize' })).toBeNull()
})

it('puts the sections in tabs above the content in a narrow page, and a link still picks its section', async () => {
  width = 560
  render(place(client(), true))
  expect(screen.queryByRole('navigation', { name: 'Customize' })).toBeNull()
  expect(screen.queryByRole('separator')).toBeNull()
  expect(tabs().getAllByRole('button')).toHaveLength(5)
  act(() => openToolSettings('connectors'))
  await screen.findByText('Issues')
  expect(
    tabs()
      .getByRole('button', { name: /^Connectors/ })
      .getAttribute('aria-pressed'),
  ).toBe('true')
  fireEvent.click(tabs().getByRole('button', { name: /^Browse/ }))
  expect(screen.queryByText('Issues')).toBeNull()
})

it('keeps the section and its content while the page changes width or is left', async () => {
  const queries = client()
  const view = render(place(queries, true))
  act(() => openToolSettings('connectors'))
  const row = await screen.findByText('Issues')
  resizeTo(560)
  expect(
    tabs()
      .getByRole('button', { name: /^Connectors/ })
      .getAttribute('aria-pressed'),
  ).toBe('true')
  // The same element, so its scroll, search and drafts are kept too.
  expect(screen.getByText('Issues')).toBe(row)
  // A page left is hidden and has no width, which says nothing about how narrow it is.
  view.rerender(place(queries, false))
  resizeTo(0)
  expect(tabs().getAllByRole('button', { hidden: true })).toHaveLength(5)
  view.rerender(place(queries, true))
  // Wide enough at once for the column to come back wider than it was.
  resizeTo(1200)
  expect(
    sections()
      .getByRole('button', { name: /^Connectors/ })
      .getAttribute('aria-current'),
  ).toBe('true')
  expect(screen.getByText('Issues')).toBe(row)
})
