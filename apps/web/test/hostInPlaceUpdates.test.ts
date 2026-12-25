// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement, useEffect, useRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SettingsSnapshot } from '@ramu/shared/settingsCompatibility'
import type { Computers } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  computers: null as Computers | null,
  listeners: new Set<() => void>(),
  reads: [] as string[],
  values: {} as Record<string, Record<string, unknown>>,
}))

const snapshot = (host: string): SettingsSnapshot => ({
  protocol: 1,
  settings: Object.entries(state.values[host] ?? {}).map(([path, value]) => ({
    path,
    value,
    schema: { type: 'boolean' },
    agentMayChange: true,
  })),
})

vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values?.[key] ?? ''),
  useLanguage: () => 'en',
}))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => state.computers,
}))
vi.mock('../src/ipc', () => ({
  bridge: { on: () => () => {} },
  ramu: { on: () => () => {} },
  invokeOn: () => Promise.reject(new Error('not answered')),
  invokerFor: () => async () => [],
  invoke: async (method: string, host?: string) => {
    if (method === 'computers.settings.get') {
      state.reads.push(host ?? '')
      return snapshot(host ?? '')
    }
    if (method === 'settings.app.snapshot') {
      state.reads.push('')
      return snapshot('')
    }
    throw new Error(`unexpected ${method}`)
  },
}))
vi.mock('../src/settings/settingsQueue', () => ({
  holdSettingWrites: () => {},
  discardHeldSettings: () => {},
  heldSettings: () => [],
  heldSettingsKey: () => '',
  subscribeHeldSettings: () => () => {},
  applyHeldSettings: async () => true,
}))
vi.mock('../src/settings/settingsLastKnown', () => ({
  rememberHostSettings: () => {},
  lastKnownHostSettings: () => undefined,
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))

const { useSettingsScope } = await import('../src/settings/SettingsScope')
const { HostSelectionProvider, useHostSelection } = await import('../src/workspace/HostSelection')

const makeHost = (id: string, name: string, status: 'connected' | 'offline' | 'connecting' = 'connected') => ({
  id,
  name,
  local: id === 'local',
  url: id === 'local' ? null : `https://${id}.local:7788`,
  status,
  running: 0,
  needsInput: 0,
  pairedAt: id === 'local' ? null : 1,
})

beforeEach(() => {
  state.reads = []
  state.values = {
    local: { threadsStartThreads: true },
    remoteA: { threadsStartThreads: false },
    remoteB: { threadsStartThreads: true },
  }
  state.computers = {
    current: 'local',
    scope: null,
    deviceName: 'local',
    computers: [makeHost('local', 'This host'), makeHost('remoteA', 'Studio')],
  } as unknown as Computers
})
afterEach(cleanup)

it('does not re-read settings or toggle loading/stale on Hosts and phones when hosts are added, renamed, or removed', async () => {
  const snapshots: { loading: boolean; stale: boolean; target: string }[] = []
  function Probe() {
    const scope = useSettingsScope('remote')
    snapshots.push({ loading: scope.loading, stale: scope.stale, target: scope.target })
    return null
  }
  const view = render(createElement(Probe))
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
  expect(state.reads).toEqual(['local'])
  snapshots.length = 0
  state.reads = []

  // Add a host (connecting, then connected), rename it, then remove it.
  state.computers = {
    ...state.computers!,
    computers: [...state.computers!.computers, makeHost('remoteB', 'Mini', 'connecting')],
  } as unknown as Computers
  await act(async () => view.rerender(createElement(Probe)))
  state.computers = {
    ...state.computers!,
    computers: [
      makeHost('local', 'This host'),
      makeHost('remoteA', 'Studio'),
      makeHost('remoteB', 'Mini', 'connected'),
    ],
  } as unknown as Computers
  await act(async () => view.rerender(createElement(Probe)))
  state.computers = {
    ...state.computers!,
    computers: [makeHost('local', 'This host'), makeHost('remoteA', 'Studio Pro'), makeHost('remoteB', 'Mini')],
  } as unknown as Computers
  await act(async () => view.rerender(createElement(Probe)))
  state.computers = {
    ...state.computers!,
    computers: [makeHost('local', 'This host')],
  } as unknown as Computers
  await act(async () => view.rerender(createElement(Probe)))
  for (let turn = 0; turn < 5; turn++) await act(async () => {})

  expect(state.reads).toEqual([])
  expect(snapshots.every((entry) => !entry.loading && !entry.stale && entry.target === 'local')).toBe(true)
})

it('updates every-host settings in place when peers are added, renamed, or removed without reloading the target host', async () => {
  let latest: ReturnType<typeof useSettingsScope> | null = null
  const sawLoading: boolean[] = []
  function Probe({ only }: { only?: string }) {
    latest = useSettingsScope('workflows', undefined, only)
    sawLoading.push(latest.loading)
    return null
  }
  const view = render(createElement(Probe, {}))
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
  expect(state.reads.sort()).toEqual(['local', 'remoteA'])
  sawLoading.length = 0
  state.reads = []

  // Rename a peer: updates name in place without re-reading anything.
  state.computers = {
    ...state.computers!,
    computers: [makeHost('local', 'This host'), makeHost('remoteA', 'Studio Renamed')],
  } as unknown as Computers
  await act(async () => view.rerender(createElement(Probe, {})))
  expect(state.reads).toEqual([])
  expect(latest!.peers.map((entry) => entry.name)).toEqual(['Studio Renamed'])

  // Add a newly connected peer: fetches only the new peer, never re-reading local or remoteA or setting loading/stale.
  state.computers = {
    ...state.computers!,
    computers: [
      makeHost('local', 'This host'),
      makeHost('remoteA', 'Studio Renamed'),
      makeHost('remoteB', 'Mini', 'connected'),
    ],
  } as unknown as Computers
  await act(async () => view.rerender(createElement(Probe, {})))
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
  expect(state.reads).toEqual(['remoteB'])
  expect(latest!.peers.map((entry) => entry.id).sort()).toEqual(['remoteA', 'remoteB'])
  expect(latest!.stale).toBe(false)

  // Remove both peers: prunes them in place without any re-reads or loading flash.
  state.reads = []
  state.computers = {
    ...state.computers!,
    computers: [makeHost('local', 'This host')],
  } as unknown as Computers
  await act(async () => view.rerender(createElement(Probe, {})))
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
  expect(state.reads).toEqual([])
  expect(latest!.peers).toEqual([])
  expect(sawLoading.every((loading) => !loading)).toBe(true)
})

it('falls back cleanly to the local host when the host targeted by Settings is forgotten', async () => {
  let latest: ReturnType<typeof useSettingsScope> | null = null
  function Probe() {
    latest = useSettingsScope('system', 'remoteA')
    return null
  }
  const view = render(createElement(Probe))
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
  expect(latest!.target).toBe('remoteA')

  state.computers = {
    ...state.computers!,
    computers: [makeHost('local', 'This host')],
  } as unknown as Computers
  await act(async () => view.rerender(createElement(Probe)))
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
  expect(latest!.target).toBe('local')
  expect(latest!.editable).toBe(true)
})

it('switches cleanly to the local host in place when the active host is forgotten without remounting or reloading', async () => {
  const seenHosts: string[] = []
  let mounts = 0
  let selectHost: ((host: string) => void) | null = null
  function ShellStub({ activeHost }: { activeHost: string }) {
    const { select } = useHostSelection()
    selectHost = (host) => select(host, { kind: 'new' })
    seenHosts.push(activeHost)
    const counted = useRef(false)
    useEffect(() => {
      if (!counted.current) {
        counted.current = true
        mounts++
      }
    }, [])
    return createElement('div', { 'data-host': activeHost })
  }
  const renderProvider = () =>
    createElement(HostSelectionProvider, {
      children: (activeHost: string) => createElement(ShellStub, { activeHost }),
    })
  const view = render(renderProvider())
  // Switch to offline remoteA (immediately activates without waiting for remote store publication).
  state.computers = {
    ...state.computers!,
    computers: [makeHost('local', 'This host'), makeHost('remoteA', 'Studio', 'offline')],
  } as unknown as Computers
  await act(async () => view.rerender(renderProvider()))
  await act(async () => selectHost!('remoteA'))
  expect(seenHosts.at(-1)).toBe('remoteA')

  // Forget remoteA: the very next render switches synchronously back to 'local' and never remounts the shell.
  seenHosts.length = 0
  state.computers = {
    ...state.computers!,
    computers: [makeHost('local', 'This host')],
  } as unknown as Computers
  await act(async () => view.rerender(renderProvider()))
  expect(seenHosts).not.toContain('remoteA')
  expect(seenHosts.at(-1)).toBe('local')
  expect(mounts).toBe(1)
})

it('keeps SettingsPanel, StatusBar, Onboarding, and multi-host pages mounted across host changes in App.tsx', () => {
  const source = readFileSync(resolve(import.meta.dirname, '../src/App.tsx'), 'utf8')
  expect(source).not.toMatch(/key=\{`settings:\$\{shownHost\}`\}/)
  expect(source).not.toMatch(/key=\{`task-area:\$\{shownHost\}`\}/)
  expect(source).not.toMatch(/key=\{`status:\$\{shownHost\}`\}/)
  expect(source).not.toMatch(/<Onboarding\s+key=\{host\}/)
  expect(source).not.toMatch(/<TaskHeader\s+key=\{shownHost\}/)
  // Host-bound task panes still key by host + workspace so same-named workspaces on different hosts stay separate.
  expect(source).toMatch(/<HeldWorkspaceStore\s+key=\{`\$\{shownHost\}:\$\{workspace\}`\}/)
})
