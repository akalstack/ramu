import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SettingEdit, SettingsSnapshot } from '@ramu/shared/settingsCompatibility'
import type { Computers } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  computers: null as Computers | null,
  values: {} as Record<string, Record<string, unknown>>,
  patches: [] as { host: string; edits: SettingEdit[] }[],
  held: [] as { host: string; path: string; value: unknown; before?: unknown }[],
  known: {} as Record<string, { at: number; value: SettingsSnapshot }>,
  refusal: null as string | null,
  refusedPath: null as string | null,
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
vi.mock('../src/workspace/computers', () => ({ useComputers: () => state.computers }))
vi.mock('../src/ipc', () => ({
  ramu: { on: () => () => {} },
  // Neither role check answers, so every host is treated as fully paired.
  invokeOn: () => Promise.reject(new Error('not answered')),
  invoke: async (method: string, host: string, edits?: SettingEdit[]) => {
    if (method === 'computers.settings.get') return snapshot(host)
    if (method === 'computers.settings.patch') {
      state.patches.push({ host, edits: edits! })
      if (state.refusal) throw new Error(state.refusal)
      if (edits!.some((edit) => edit.path === state.refusedPath))
        throw new Error(`Unsupported setting: ${state.refusedPath}`)
      for (const edit of edits!) state.values[host]![edit.path] = edit.value
      return snapshot(host)
    }
    throw new Error(`unexpected ${method}`)
  },
}))

vi.mock('../src/settings/settingsQueue', () => ({
  holdSettingWrites: (writes: typeof state.held) => {
    state.held = [...state.held.filter((held) => !writes.some((write) => write.path === held.path)), ...writes]
  },
  discardHeldSettings: (host: string, paths: string[]) => {
    state.held = state.held.filter((held) => held.host !== host || !paths.includes(held.path))
  },
  heldSettings: (host: string) => state.held.filter((held) => held.host === host),
  heldSettingsKey: () => JSON.stringify(state.held),
  subscribeHeldSettings: () => () => {},
  applyHeldSettings: async () => true,
}))
vi.mock('../src/settings/settingsLastKnown', () => ({
  rememberHostSettings: (host: string, snapshot: SettingsSnapshot) => {
    if (host) state.known[host] = { at: 5, value: snapshot }
  },
  lastKnownHostSettings: (host: string) => state.known[host],
}))

const { useSettingsScope } = await import('../src/settings/SettingsScope')
type Scope = ReturnType<typeof useSettingsScope>

let root: Root | null = null
let scope: Scope | null = null
function Harness({ section, only }: { section: string; only?: string }) {
  scope = useSettingsScope(section, undefined, only)
  return null
}
const saveAs = async (settings: Scope, values: Record<string, unknown>) => {
  await act(
    async () =>
      void (await settings.save({ ...settings.preferences, ...values }, settings.models, Object.keys(values))),
  )
}
async function open(section = 'workflows', only?: string) {
  const container = {
    nodeType: 1,
    nodeName: 'DIV',
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument: { defaultView: globalThis.window, addEventListener() {}, removeEventListener() {} },
    addEventListener() {},
    removeEventListener() {},
  }
  await act(async () => {
    root = createRoot(container as unknown as Element)
    root.render(createElement(Harness, { section, only }))
  })
  // The hosts' reads resolve on later turns.
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
  return scope!
}
const host = (id: string, name: string) => ({
  id,
  name,
  status: 'connected' as const,
  running: 0,
  needsInput: 0,
  pairedAt: null,
})

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('window', {
    event: undefined,
    HTMLIFrameElement: class {},
    addEventListener() {},
    removeEventListener() {},
  })
  state.values = { laptop: { threadsStartThreads: true }, server: { threadsStartThreads: false } }
  state.patches = []
  state.held = []
  state.known = {}
  state.refusal = null
  state.refusedPath = null
  state.computers = {
    current: 'laptop',
    scope: null,
    deviceName: 'laptop',
    computers: [host('laptop', 'Laptop'), host('server', 'Home server')],
  } as unknown as Computers
})
afterEach(() => {
  act(() => root?.unmount())
  root = null
  scope = null
  vi.unstubAllGlobals()
})

it('saves a setting kept everywhere on every connected host in one action', async () => {
  state.values = { laptop: { threadsStartThreads: true }, server: { threadsStartThreads: true } }
  const settings = await open()
  expect(settings.targets.map((entry) => entry.id)).toEqual(['laptop'])
  expect(settings.peers.map((entry) => entry.id)).toEqual(['server'])
  await saveAs(settings, { threadsStartThreads: false })
  expect(state.patches.map((patch) => patch.host).sort()).toEqual(['laptop', 'server'])
  expect(state.values.server!.threadsStartThreads).toBe(false)
  expect(scope!.status?.text).toBe('Saved on 2 hosts')
})

it('shows and changes only the one host an every-host page was set to', async () => {
  state.computers = {
    ...state.computers!,
    computers: [...state.computers!.computers, { ...host('mini', 'Ahmads-mini'), status: 'disconnected' }],
  } as unknown as Computers
  const settings = await open('workflows', 'server')
  expect(settings.single).toBe(true)
  expect(settings.target).toBe('server')
  expect(settings.hosts('threadsStartThreads')).toEqual([
    expect.objectContaining({ id: 'server', state: 'ready', value: false }),
  ])
  expect(settings.differing('threadsStartThreads')).toEqual([])
  await saveAs(settings, { threadsStartThreads: true })
  expect(state.patches.map((patch) => patch.host)).toEqual(['server'])
  expect(state.values.laptop!.threadsStartThreads).toBe(true)
  expect(state.held).toEqual([])
})

it('shows an offline host chosen for the page from what it last reported, and holds changes for it', async () => {
  state.computers = {
    ...state.computers!,
    computers: [...state.computers!.computers, { ...host('mini', 'Ahmads-mini'), status: 'disconnected' }],
  } as unknown as Computers
  state.values.mini = { threadsStartThreads: true }
  state.known.mini = {
    at: 1234,
    value: {
      ...snapshot('mini'),
      preferences: { threadsStartThreads: true } as SettingsSnapshot['preferences'],
      catalogs: [
        {
          provider: 'codex',
          models: [
            { provider: 'codex', id: 'gpt-5', name: 'GPT-5', efforts: [], defaultEffort: null, isDefault: true },
          ],
        },
      ] as SettingsSnapshot['catalogs'],
    },
  }
  const settings = await open('workflows', 'mini')
  expect(settings.lastKnown).toEqual({ at: 1234, name: 'Ahmads-mini' })
  // The Models page offers the models the host last reported.
  expect(settings.catalogs.flatMap((catalog) => catalog.models.map((model) => model.id))).toEqual(['gpt-5'])
  expect(settings.ready).toBe(false)
  expect(settings.editable).toBe(true)
  expect(settings.preferences.threadsStartThreads).toBe(true)
  await saveAs(settings, { threadsStartThreads: false })
  expect(state.patches).toEqual([])
  expect(state.held).toEqual([
    expect.objectContaining({ host: 'mini', path: 'threadsStartThreads', value: false, before: true }),
  ])
  expect(scope!.held('threadsStartThreads')).toEqual(expect.objectContaining({ value: false }))
  expect(scope!.preferences.threadsStartThreads).toBe(false)
  // Put back to what the host last reported, nothing waits for it.
  await saveAs(scope!, { threadsStartThreads: true })
  expect(state.held).toEqual([])
})

it('keeps a page about one machine on its own host whatever an every-host page was set to', async () => {
  const settings = await open('system', 'server')
  expect(settings.single).toBe(false)
  expect(settings.target).toBe('laptop')
})

it('says where a host differs', async () => {
  const settings = await open()
  expect(settings.differing('threadsStartThreads')).toEqual([
    { id: 'server', name: 'Home server', locked: false, value: false },
  ])
})

it('holds a change for an offline host and says it will apply when it is back', async () => {
  state.values = { laptop: { threadsStartThreads: true }, server: { threadsStartThreads: true } }
  state.computers = {
    ...state.computers!,
    computers: [...state.computers!.computers, { ...host('mini', 'Ahmads-mini'), status: 'disconnected' }],
  } as unknown as Computers
  const settings = await open()
  await saveAs(settings, { threadsStartThreads: false })
  expect(state.held).toEqual([expect.objectContaining({ host: 'mini', path: 'threadsStartThreads', value: false })])
  expect(scope!.status).toEqual({
    text: 'Saved on 2 of 3 · Ahmads-mini offline, will apply when it’s back',
    tone: 'pending',
    retry: true,
  })
})

it('keeps a device setting here and a host setting on the page’s host', async () => {
  state.values = {
    laptop: { language: 'en', keepAwake: false },
    server: { language: 'en', keepAwake: false },
  }
  await saveAs(await open('appearance'), { language: 'id' })
  expect(state.patches.map((patch) => patch.host)).toEqual(['laptop'])
  act(() => root?.unmount())
  state.patches = []
  state.computers = { ...state.computers!, scope: 'server' }
  const system = await open('system')
  expect(system.targets.map((entry) => entry.id)).toEqual(['server'])
  await saveAs(system, { keepAwake: true })
  expect(state.patches.map((patch) => patch.host)).toEqual(['server'])
})

it('leaves a host’s override of a hybrid setting alone, and removes it on request', async () => {
  state.values = { laptop: { warmHelpers: true }, server: { warmHelpers: false } }
  state.computers = {
    ...state.computers!,
    computers: [...state.computers!.computers, host('mini', 'Mini')],
  } as unknown as Computers
  state.values.mini = { warmHelpers: true }
  const settings = await open('threads')
  expect(settings.differing('warmHelpers').map((entry) => entry.id)).toEqual(['server'])
  await saveAs(settings, { warmHelpers: false })
  expect(state.patches.map((patch) => patch.host).sort()).toEqual(['laptop', 'mini'])
  expect(state.values.server!.warmHelpers).toBe(false)
})

it('Match gives the linked hosts this host’s value, and Undo puts them back', async () => {
  const settings = await open()
  let undo: (() => Promise<void>) | undefined
  await act(async () => {
    undo = await settings.match(['threadsStartThreads'])
  })
  expect(state.patches).toEqual([
    { host: 'server', edits: [expect.objectContaining({ path: 'threadsStartThreads', before: false, value: true })] },
  ])
  expect(scope!.differing('threadsStartThreads')).toEqual([])
  await act(async () => undo!())
  expect(state.values.server!.threadsStartThreads).toBe(false)
  expect(state.values.laptop!.threadsStartThreads).toBe(true)
})

it('edits the host the sidebar shows, except on a page about this device', async () => {
  state.computers = { ...state.computers!, scope: 'server' }
  const machine = await open('computer')
  expect(machine.targets.map((entry) => entry.id)).toEqual(['server'])
  expect(machine.pageScope).toBe('host')
  act(() => root?.unmount())
  const device = await open('appearance')
  expect(device.targets.map((entry) => entry.id)).toEqual(['laptop'])
})

it('names each setting once when saving again after a host refused', async () => {
  state.computers = { ...state.computers!, computers: [host('laptop', 'Laptop')] } as unknown as Computers
  await open()
  state.refusal = 'Nope'
  await saveAs(scope!, { threadsStartThreads: false })
  state.refusal = null
  await saveAs(scope!, { threadsStartThreads: false })
  expect(state.patches.at(-1)!.edits.map((edit) => edit.path)).toEqual(['threadsStartThreads'])
  expect(scope!.edited.size).toBe(0)
})

it('names a setting once when its control also marked it as edited', async () => {
  const settings = await open()
  // What choosing from a control does: it marks the row, and the page also sees its value changed.
  await act(async () => settings.mark('threadsStartThreads'))
  state.values = { laptop: { threadsStartThreads: true }, server: { threadsStartThreads: true } }
  await saveAs(scope!, { threadsStartThreads: false })
  for (const patch of state.patches) expect(patch.edits.map((edit) => edit.path)).toEqual(['threadsStartThreads'])
  expect(state.patches.length).toBeGreaterThan(0)
})

it('saves the other settings when the host refuses one, until the person discards it', async () => {
  state.values = { laptop: { threadsStartThreads: true, modelPerTask: true } }
  state.computers!.computers = [host('laptop', 'Laptop')] as never
  state.refusedPath = 'modelPerTask'
  const settings = await open()
  await saveAs(settings, { modelPerTask: false, threadsStartThreads: false })
  expect(state.values.laptop).toEqual({ threadsStartThreads: false, modelPerTask: true })
  expect(scope!.error).toContain('Unsupported setting: modelPerTask')
  expect([...scope!.edited]).toEqual(['modelPerTask'])
  await act(async () => scope!.dismiss())
  for (let turn = 0; turn < 5; turn++) await act(async () => {})
  expect(scope!.error).toBeNull()
  expect([...scope!.edited]).toEqual([])
  state.patches = []
  await saveAs(scope!, { threadsStartThreads: true })
  expect(state.patches.map((patch) => patch.edits.map((edit) => edit.path))).toEqual([['threadsStartThreads']])
})

it('saves the rest when a changed setting is no longer offered', async () => {
  state.values = { laptop: { threadsStartThreads: true } }
  state.computers!.computers = [host('laptop', 'Laptop')] as never
  const settings = await open()
  await saveAs(settings, { modelPerTask: false, threadsStartThreads: false })
  expect(state.values.laptop).toEqual({ threadsStartThreads: false })
  expect(scope!.error).toBe('Setting options changed. Reload before saving.')
})
