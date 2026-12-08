import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  working: null as string[] | null,
  invoke: vi.fn(),
  invokeUncachedOn: vi.fn(),
}))
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useState: () => [state.working, vi.fn()],
  useEffect() {},
}))
vi.mock('../src/ipc', () => ({ invoke: state.invoke, invokeUncachedOn: state.invokeUncachedOn }))
vi.mock('../src/Menu', () => ({
  Dialog: ({ title, confirmLabel, children }: { title: string; confirmLabel: string; children: ReactNode }) =>
    createElement('div', null, createElement('h3', null, title), children, createElement('button', null, confirmLabel)),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('@/components/app-toaster', () => ({ notify: { add: vi.fn() } }))
vi.mock('../src/chat/notificationCenter', () => ({ TOAST_MS: { success: 1 } }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, unknown>) =>
    text.replace(/\{(\d)\}/g, (_match, key: string) => String(values?.[key] ?? '')),
}))
import { RestartServiceDialog, restartHostService } from '../src/settings/RestartHostService'

const studio = { id: 'studio', name: 'Studio' } as Parameters<typeof RestartServiceDialog>[0]['computer']
beforeEach(() => {
  vi.useFakeTimers()
  state.invoke.mockReset()
  state.invokeUncachedOn.mockReset()
})
afterEach(() => vi.useRealTimers())

it('asks the other host to restart through its settings route and waits for a new process', async () => {
  const pids = [7, 7, 9]
  state.invokeUncachedOn.mockImplementation(async (_id: string, method: string) =>
    method === 'background.status' ? { pid: pids.shift(), version: '2.0.0-alpha.8' } : [],
  )
  state.invoke.mockResolvedValue(undefined)
  const done = restartHostService('studio')
  await vi.advanceTimersByTimeAsync(5000)
  await expect(done).resolves.toEqual({ pid: 9, version: '2.0.0-alpha.8' })
  expect(state.invoke).toHaveBeenCalledWith('computers.settings.invoke', 'studio', 'background.restart', [])
  expect(state.invokeUncachedOn).toHaveBeenCalledWith('studio', 'background.status')
})

it('reports a host that refuses the restart without waiting', async () => {
  state.invokeUncachedOn.mockResolvedValue({ pid: 7 })
  state.invoke.mockRejectedValue(new Error('This host runs an older Ramu that can’t do this yet.'))
  await expect(restartHostService('studio')).rejects.toThrow('older Ramu')
})

it('names the threads it stops and says unfinished threads resume', () => {
  state.working = ['Fix login', 'Release notes']
  const html = renderToStaticMarkup(createElement(RestartServiceDialog, { computer: studio, onClose: () => {} }))
  expect(html).toContain('Restart the service on Studio?')
  expect(html).toContain('This stops the agents working in Fix login, Release notes there.')
  expect(html).toContain('Unfinished threads resume after the restart.')
  expect(html).toContain('the newest Ramu installed on that host')
})

it('says nothing stops when no agent works there', () => {
  state.working = []
  const html = renderToStaticMarkup(createElement(RestartServiceDialog, { computer: studio, onClose: () => {} }))
  expect(html).toContain('No agents are working there.')
})
