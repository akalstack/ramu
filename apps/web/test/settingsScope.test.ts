import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SettingEdit, SettingsSnapshot } from '@ramu/shared/settingsCompatibility'
import type { Computers } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  computers: null as Computers | null,
  values: {} as Record<string, Record<string, unknown>>,
  patches: [] as { host: string; edits: SettingEdit[] }[],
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
      for (const edit of edits!) state.values[host]![edit.path] = edit.value
      return snapshot(host)
    }
    throw new Error(`unexpected ${method}`)
  },
}))

const { useSettingsScope } = await import('../src/settings/SettingsScope')
type Scope = ReturnType<typeof useSettingsScope>

let root: Root | null = null
let scope: Scope | null = null
function Harness({ section }: { section: string }) {
  scope = useSettingsScope(section)
  return null
}
async function open(section = 'workflows') {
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
    root.render(createElement(Harness, { section }))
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
  state.values = { laptop: { browserControl: true }, server: { browserControl: false } }
  state.patches = []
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

it('edits the host the person is on and says where a linked host differs', async () => {
  const settings = await open()
  expect(settings.targets.map((entry) => entry.id)).toEqual(['laptop'])
  expect(settings.peers.map((entry) => entry.id)).toEqual(['server'])
  expect(settings.differing('browserControl')).toEqual([{ id: 'server', name: 'Home server', locked: false }])
  await act(
    async () =>
      void (await settings.save({ ...settings.preferences, browserControl: false }, settings.models, [
        'browserControl',
      ])),
  )
  // Save writes only here; the linked host keeps its own value.
  expect(state.patches.map((patch) => patch.host)).toEqual(['laptop'])
  expect(state.values.server!.browserControl).toBe(false)
  expect(scope!.differing('browserControl')).toEqual([])
})

it('Match gives the linked hosts this host’s value, and Undo puts them back', async () => {
  const settings = await open()
  let undo: (() => Promise<void>) | undefined
  await act(async () => {
    undo = await settings.match(['browserControl'])
  })
  expect(state.patches).toEqual([
    { host: 'server', edits: [expect.objectContaining({ path: 'browserControl', before: false, value: true })] },
  ])
  expect(scope!.differing('browserControl')).toEqual([])
  await act(async () => undo!())
  expect(state.values.server!.browserControl).toBe(false)
  expect(state.values.laptop!.browserControl).toBe(true)
})

it('edits the host the sidebar shows, and on a page about one machine reads no other host', async () => {
  state.computers = { ...state.computers!, scope: 'server' }
  const settings = await open()
  expect(settings.targets.map((entry) => entry.id)).toEqual(['server'])
  expect(settings.differing('browserControl').map((entry) => entry.id)).toEqual(['laptop'])
  act(() => root?.unmount())
  const machine = await open('computer')
  expect(machine.peers).toEqual([])
  expect(machine.differing('browserControl')).toEqual([])
})
