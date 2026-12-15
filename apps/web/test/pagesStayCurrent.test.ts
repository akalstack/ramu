// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const events = vi.hoisted(() => {
  const listeners = new Map<string, Set<(payload: unknown, from?: string) => void>>()
  const on = (channel: string, listener: (payload: unknown, from?: string) => void) => {
    const set = listeners.get(channel) ?? new Set()
    listeners.set(channel, set.add(listener))
    return () => void set.delete(listener)
  }
  const invoke = vi.fn(async (_method: string) => [] as unknown[])
  window.ramu = { on, invoke, invokeOn: vi.fn(async () => []) } as unknown as typeof window.ramu
  return {
    on,
    invoke,
    tell(channel: string, payload: unknown, from?: string) {
      for (const listener of [...(listeners.get(channel) ?? [])]) listener(payload, from)
    },
  }
})

vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage() {}, formatLocale: () => 'en' }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', invoke: events.invoke }),
  useHostId: () => 'local',
  HostProvider: () => null,
}))
vi.mock('../src/workspace/workspace', () => ({
  useHostRuntime: () => ({ on: events.on }),
  useWorkspace: () => ({}),
  onHostEvent: () => () => {},
}))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => ({ current: 'local', computers: [] }) }))

import { queryClient, recoverDataOn } from '../src/dataQueries'
import { useRoutines } from '../src/routines/RoutinesPage'
import { SettingsScopeContext, useSettingsEvents } from '../src/settings/SettingsScope'
import { onHostChanges } from '../src/workspace/hostChanges'

afterEach(() => {
  queryClient.clear()
  events.invoke.mockClear()
})

const reads = (method: string) => events.invoke.mock.calls.filter(([name]) => name === method).length

describe('pages left open', () => {
  it('reads routines again when the host is back after a gap, and not when nothing was missed', async () => {
    const { unmount } = renderHook(() => useRoutines())
    await waitFor(() => expect(reads('routines.list')).toBe(1))
    act(() => events.tell('background:connection', { connected: true, resumed: true }))
    expect(reads('routines.list')).toBe(1)
    act(() => events.tell('background:connection', { connected: true }))
    await waitFor(() => expect(reads('routines.list')).toBe(2))
    expect(reads('routines.runs')).toBe(2)
    unmount()
  })

  it('follows a linked host’s own events while its settings are shown', () => {
    const scope = { primaryId: 'linked' } as never
    const { result } = renderHook(() => useSettingsEvents(), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(SettingsScopeContext.Provider, { value: scope }, children),
    })
    const heard = vi.fn()
    const off = result.current('identities:changed', heard)
    events.tell('identities:changed', null)
    expect(heard).not.toHaveBeenCalled()
    events.tell('identities:changed', null, 'linked')
    expect(heard).toHaveBeenCalledTimes(1)
    off()
  })

  it('reads the lists on screen that name no host again after a gap', async () => {
    const read = vi.fn(async () => 'rules')
    const other = vi.fn(async () => 'theirs')
    const { QueryObserver } = await import('@tanstack/react-query')
    const stops = [
      new QueryObserver(queryClient, { queryKey: ['rules', 'local'], queryFn: read }).subscribe(() => {}),
      new QueryObserver(queryClient, { queryKey: ['ipc', 'other', 'agent.list'], queryFn: other }).subscribe(() => {}),
    ]
    await waitFor(() => expect(queryClient.isFetching()).toBe(0))
    await recoverDataOn('local')
    expect(read).toHaveBeenCalledTimes(2)
    expect(other).toHaveBeenCalledTimes(1)
    stops.forEach((stop) => stop())
  })

  it('re-reads on the channels it names, until it closes', () => {
    const reload = vi.fn()
    const off = onHostChanges(events.on as never, ['memory:changed'], reload)
    events.tell('memory:changed', {})
    events.tell('background:connection', { connected: false })
    events.tell('background:connection', { connected: true })
    expect(reload).toHaveBeenCalledTimes(2)
    off()
    events.tell('memory:changed', {})
    expect(reload).toHaveBeenCalledTimes(2)
  })
})
