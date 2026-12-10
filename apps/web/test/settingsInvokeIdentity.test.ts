import { beforeEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({
  ref: { current: null as unknown },
  deps: [] as unknown[],
  value: undefined as unknown,
  invoke: vi.fn(),
}))
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useRef: () => state.ref,
  useMemo: (run: () => unknown, deps: unknown[]) => {
    if (state.value && deps.length === state.deps.length && deps.every((dep, index) => dep === state.deps[index]))
      return state.value
    state.deps = deps
    state.value = run()
    return state.value
  },
}))
vi.mock('../src/ipc', () => ({ invoke: state.invoke, invokeOn: state.invoke, ramu: {} }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null, statusText: String }))
vi.mock('../src/Menu', () => ({ Dropdown: () => null }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text }))
import { useScopedInvoke, type SettingsScope } from '../src/settings/SettingsScope'
const scope = (id: string) =>
  ({ primaryId: id, target: id, ready: true, targets: [{ id, viewOnly: false }] }) as SettingsScope
beforeEach(() => {
  state.value = undefined
  state.deps = []
  state.invoke.mockReset().mockResolvedValue(undefined)
})
it('keeps a stable route within a snapshot, invalidates host-bound loads, and refuses the old route', async () => {
  const a = scope('a')
  const original = useScopedInvoke(a)
  expect(useScopedInvoke({ ...a })).toBe(original)
  const b = scope('b')
  const next = useScopedInvoke(b)
  expect(next).not.toBe(original)
  await expect(original('rules.list')).rejects.toThrow('host changed')
  expect(state.invoke).not.toHaveBeenCalled()
  await next('rules.list')
  expect(state.invoke).toHaveBeenCalledWith('computers.settings.invoke', 'b', 'rules.list', [])
})
it('invalidates loads when access/readiness changes without allowing stale viewer writes', async () => {
  const original = scope('a')
  const route = useScopedInvoke(original)
  const viewer = { ...original, targets: [{ id: 'a', viewOnly: true }] } as SettingsScope
  const viewerRoute = useScopedInvoke(viewer)
  expect(viewerRoute).not.toBe(route)
  await expect(route('background.restart')).rejects.toThrow('view-only')
  const stale = { ...viewer, stale: true }
  const staleRoute = useScopedInvoke(stale)
  // A refresh behind the page keeps the route: the screens' loads stay and their calls wait for it.
  expect(staleRoute).toBe(viewerRoute)
  // A read made while the settings reload waits for them instead of failing, then goes to the same host.
  const read = staleRoute('settings.app.snapshot')
  await new Promise((resume) => setTimeout(resume, 20))
  expect(state.invoke).not.toHaveBeenCalled()
  useScopedInvoke({ ...viewer, stale: false } as SettingsScope)
  await read
  expect(state.invoke).toHaveBeenCalledWith('computers.settings.invoke', 'a', 'settings.app.snapshot', [])
})
it('keeps the route when a setting is saved or the page re-renders, and changes it on a host switch', () => {
  const a = scope('a')
  const route = useScopedInvoke(a)
  // Each render filters a new `targets` array, and a save hands back a new snapshot for the same host and role.
  const saved = { ...a, targets: [{ id: 'a', viewOnly: false, snapshot: {} }], loadKey: 'a:0' } as SettingsScope
  expect(useScopedInvoke(saved)).toBe(route)
  expect(useScopedInvoke({ ...saved, targets: [...saved.targets] })).toBe(route)
  expect(useScopedInvoke(scope('b'))).not.toBe(route)
})
it('sends reads and actions to the host Settings edits, never to a linked host it only compares with', async () => {
  const linked = {
    primaryId: 'a',
    target: 'a',
    ready: true,
    targets: [{ id: 'a', viewOnly: false }],
    peers: [{ id: 'b', viewOnly: false }],
  } as SettingsScope
  const route = useScopedInvoke(linked)
  await route('providers.updates')
  await route('providers.statusOf', 'claude-code')
  expect(state.invoke).toHaveBeenCalledWith('computers.settings.invoke', 'a', 'providers.updates', [])
  expect(state.invoke).toHaveBeenCalledWith('computers.settings.invoke', 'a', 'providers.statusOf', ['claude-code'])
  expect(state.invoke).not.toHaveBeenCalledWith('computers.settings.invoke', 'b', expect.anything(), expect.anything())
})
