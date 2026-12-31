import { beforeEach, afterEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({
  cursor: 0,
  slots: [] as any[],
  effects: [] as (() => void)[],
  viewer: false,
  allowed: true,
  mayUse: true,
  invoke: vi.fn(),
  host: { id: 'host' },
}))
vi.mock('../src/ipc', () => ({ ramu: { invoke: state.invoke }, copyText: async () => {} }))
vi.mock('../src/views/BrowserTabChip', () => ({ BrowserTabChip: 'tab', BlankTabChip: 'blank' }))
vi.mock('../src/views/BrowserStart', () => ({ BrowserStart: 'start' }))
vi.mock('../src/settings/DevicePermissions', () => ({ PermissionNeeded: 'permission', useMayUse: () => state.mayUse }))
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useRef: (value: unknown) => (state.slots[state.cursor++] ??= { current: value }),
  useState: (value: unknown) => {
    const index = state.cursor++
    if (!(index in state.slots)) state.slots[index] = value
    return [
      state.slots[index],
      (next: unknown) => {
        state.slots[index] = typeof next === 'function' ? next(state.slots[index]) : next
      },
    ]
  },
  useCallback: (run: unknown, deps: unknown[]) => {
    const index = state.cursor++,
      previous = state.slots[index]
    if (!previous || deps.some((dep, i) => dep !== previous.deps[i])) state.slots[index] = { deps, value: run }
    return state.slots[index].value
  },
  useEffect: (run: () => void | (() => void), deps: unknown[]) => {
    const index = state.cursor++,
      previous = state.slots[index]
    if (!previous || deps.some((dep, i) => dep !== previous.deps[i]))
      state.effects.push(() => {
        previous?.cleanup?.()
        state.slots[index] = { deps, cleanup: run() }
      })
  },
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ ...state.host, invoke: state.invoke }),
  useHostConnection: () => ({ name: 'Mac mini', connecting: false, offline: false }),
}))
vi.mock('../src/workspace/workspace', () => ({
  onHostEvent: () => () => {},
  useWorkspaceTask: () => ({ status: 'running' }),
}))
vi.mock('../src/composer/useHostWriteAccess', () => {
  const canWrite = () => !state.viewer
  return { useHostWriteAccess: () => ({ viewOnly: state.viewer, canWrite }) }
})
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: {} }) }))
vi.mock('../src/views/searchEngine', () => ({
  useSearchEngine: () => ({ template: 'https://search.example/?q={query}' }),
}))
vi.mock('../src/views/browserNavigation', () => ({
  takeBrowserNavigation: () => undefined,
  onBrowserNavigation: () => () => {},
}))
vi.mock('../src/views/browserPane', () => ({
  takeWantedTab: () => undefined,
  onWantedTab: () => () => {},
  NEW_TAB: 'new',
}))
vi.mock('../src/views/BrowserDownloadsPopover', () => ({ BrowserDownloadsPopover: 'Popover' }))
vi.mock('@/components/desktop-button', () => ({ Button: 'Button' }))
vi.mock('@/components/desktop-input', () => ({ Input: 'Input' }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text }))
import { ControlBar } from '../src/views/ControlBar'
import { HostBrowserView } from '../src/views/HostBrowserView'
import { HostBrowserDownloads } from '../src/views/HostBrowserDownloads'
type Node = { type?: unknown; props: Record<string, any> }
const nodes = (value: unknown): Node[] =>
  !value || typeof value !== 'object'
    ? []
    : [value as Node, ...[(value as Node).props?.children].flat(Infinity).flatMap(nodes)]
const RenderBrowser = () => {
  state.cursor = 0
  return HostBrowserView({ taskId: 'task', view: { id: 'view', kind: 'browser' }, visible: true })
}
const flush = async () => {
  state.effects.splice(0).forEach((run) => run())
  for (let i = 0; i < 10; i++) await Promise.resolve()
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  state.slots = []
  state.effects = []
  state.host = { id: 'host' }
  state.viewer = false
  state.allowed = true
  state.mayUse = true
  state.invoke.mockReset().mockResolvedValue([])
})
afterEach(() => {
  state.viewer = true
  state.allowed = false
  for (const slot of state.slots) slot?.cleanup?.()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
/** The page layout the picture shows, which goes back with every press on it. */
const PAGE = { layout: 3, width: 100, height: 100 }

it('does not poll or expose the host browser to a viewer', async () => {
  state.viewer = true
  const tree = nodes(RenderBrowser())
  await flush()
  expect(tree.some((node) => node.props.role === 'status' && node.props.children.includes('full access'))).toBe(true)
  expect(tree.some((node) => node.props.hidden === true && node.props.inert === true)).toBe(true)
  expect(state.invoke).not.toHaveBeenCalled()
})
it('keeps the address draft and refuses a retained submit and download access after a role change', async () => {
  RenderBrowser()
  await flush()
  let tree = nodes(RenderBrowser())
  const address = tree.find((node) => node.props['aria-label'] === 'Address')!
  address.props.onChange({ target: { value: 'https://kept.example' } })
  tree = nodes(RenderBrowser())
  const submit = tree.find((node) => node.type === 'form')!.props.onSubmit
  const downloads = tree.find((node) => node.type === HostBrowserDownloads)!
  state.viewer = true
  RenderBrowser()
  state.invoke.mockClear()
  submit({ preventDefault() {} })
  await flush()
  expect(state.invoke).not.toHaveBeenCalled()
  expect(downloads.props.canAccess()).toBe(false)
  state.viewer = false
  expect(nodes(RenderBrowser()).find((node) => node.props['aria-label'] === 'Address')!.props.value).toBe(
    'https://kept.example',
  )
})
// What the toolbar holds for the downloads: whether their list is open.
let downloadsOpen = false
beforeEach(() => {
  downloadsOpen = false
})
const inBar = () => ({
  visible: false,
  place: { open: downloadsOpen, onOpenChange: (open: boolean) => void (downloadsOpen = open), menu: null },
  onWaits() {},
})
it('refuses a retained download approval after its parent revokes access', async () => {
  const render = () => {
    state.cursor = 0
    return HostBrowserDownloads({ taskId: 'task', tabId: 'tab', own: true, canAccess: () => state.allowed, ...inBar() })
  }
  const allow = nodes(render()).find((node) => node.props.children === 'Allow next download')!
  state.allowed = false
  allow.props.onClick()
  await flush()
  expect(state.invoke).not.toHaveBeenCalled()
})

it('drops a pending owner poll after access becomes view-only', async () => {
  let finish!: (value: unknown) => void
  state.invoke.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  RenderBrowser()
  await flush()
  state.viewer = true
  RenderBrowser()
  await flush()
  finish([{ id: 'tab', url: 'https://old.example' }])
  await flush()
  expect(state.invoke.mock.calls.map(([method]) => method)).toEqual(['hostBrowser.list'])
})

it('closes a restricted downloads popup without discarding its save-path draft', async () => {
  const canAccess = () => state.allowed
  const RenderDownloads = () => {
    state.cursor = 0
    return HostBrowserDownloads({ taskId: 'task', own: true, canAccess, ...inBar() })
  }
  const first = RenderDownloads()
  first.props.onOpenChange(true)
  state.invoke.mockResolvedValue([{ id: 'file', name: 'report.txt', state: 'completed', received: 10 }])
  RenderDownloads()
  await flush()
  nodes(RenderDownloads())
    .find((node) => node.props['aria-label'] === 'Save to workspace path')!
    .props.onChange({ target: { value: 'kept/report.txt' } })
  state.allowed = false
  const restricted = RenderDownloads()
  expect(restricted.props.open).toBe(false)
  state.allowed = true
  const restored = RenderDownloads()
  expect(restored.props.open).toBe(true)
  expect(nodes(restored).find((node) => node.props['aria-label'] === 'Save to workspace path')!.props.value).toBe(
    'kept/report.txt',
  )
})

it('keeps an address draft when a retained tab selection loses host access', async () => {
  state.invoke.mockImplementation(async (method: string) =>
    method === 'hostBrowser.list'
      ? [
          { id: 'first', url: 'https://first.example', title: 'First', inputReady: false },
          { id: 'second', url: 'https://second.example', title: 'Second', inputReady: false },
        ]
      : null,
  )
  RenderBrowser()
  await flush()
  let tree = nodes(RenderBrowser())
  tree
    .find((node) => node.props['aria-label'] === 'Address')!
    .props.onChange({ target: { value: 'https://kept.example' } })
  tree = nodes(RenderBrowser())
  const other = tree.find((node) => node.type === 'tab' && node.props.active === false)!
  const select = () => other.props.actions.select(other.props.tab)
  state.viewer = true
  RenderBrowser()
  select()
  state.viewer = false
  expect(nodes(RenderBrowser()).find((node) => node.props['aria-label'] === 'Address')!.props.value).toBe(
    'https://kept.example',
  )
})

it('streams frames separately from metadata and stops both when the window is backgrounded', async () => {
  const tab = { id: 'tab', generation: 1, controller: 'agent', url: 'https://site.example', inputReady: false }
  let finish!: (frame: unknown) => void
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'hostBrowser.list') return [tab]
    if (method === 'hostBrowser.nextFrame')
      return new Promise((resolve) => {
        finish = resolve
      })
    return null
  })
  RenderBrowser()
  await flush()
  RenderBrowser()
  await flush()
  expect(state.invoke.mock.calls.map(([method]) => method)).toContain('hostBrowser.nextFrame')
  expect(state.invoke.mock.calls.map(([method]) => method)).not.toContain('hostBrowser.frame')
  const changed = vi
    .mocked(document.addEventListener)
    .mock.calls.find(([name]) => name === 'visibilitychange')![1] as () => void
  Object.assign(document, { hidden: true })
  changed()
  RenderBrowser()
  await flush()
  expect(state.invoke).toHaveBeenCalledWith('hostBrowser.disconnect')
  finish({ mimeType: 'image/jpeg', data: 'late', width: 100, height: 100, sequence: 1 })
  await flush()
  expect(nodes(RenderBrowser()).some((node) => node.props.src?.includes('late'))).toBe(false)
})

it('keeps wheel gestures responsive while earlier input is in flight and preserves their order', async () => {
  const tab = { id: 'tab', generation: 1, controller: 'human', url: 'https://site.example', inputReady: true }
  let finish!: () => void
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'hostBrowser.list') return [tab]
    if (method === 'hostBrowser.take') return tab
    if (method === 'hostBrowser.nextFrame')
      return { mimeType: 'image/jpeg', data: 'image', width: 100, height: 100, sequence: 1 }
    if (method === 'hostBrowser.input')
      return new Promise<void>((resolve) => {
        finish = resolve
      })
    return null
  })
  RenderBrowser()
  await flush()
  RenderBrowser()
  await flush()
  let tree = nodes(RenderBrowser())
  tree.find((node) => node.type === ControlBar)!.props.onTake()
  await flush()
  RenderBrowser()
  await flush()
  tree = nodes(RenderBrowser())
  const page = tree.find((node) => node.props['aria-label'] === 'Page')!
  const element = { addEventListener: vi.fn(), removeEventListener: vi.fn() }
  page.props.ref(element)
  const wheel = element.addEventListener.mock.calls[0]![1] as (event: unknown) => void
  expect(element.addEventListener).toHaveBeenCalledWith('wheel', expect.any(Function), { passive: false })
  const preventDefault = vi.fn()
  wheel({ preventDefault, deltaX: 0, deltaY: 10 })
  wheel({ preventDefault, deltaX: 0, deltaY: 20 })
  wheel({ preventDefault, deltaX: 0, deltaY: 30 })
  expect(preventDefault).toHaveBeenCalledTimes(3)
  expect(state.invoke.mock.calls.filter(([method]) => method === 'hostBrowser.input')).toHaveLength(1)
  finish()
  await flush()
  expect(
    state.invoke.mock.calls.filter(([method]) => method === 'hostBrowser.input').map((call) => call.at(-1)),
  ).toEqual([
    { kind: 'scroll', x: 0, y: 10 },
    { kind: 'scroll', x: 0, y: 50 },
  ])
  finish()
  await flush()
})

it('offers a permission request instead of Take over when this computer lacks the Browser permission', async () => {
  const tab = { id: 'tab', generation: 1, controller: 'agent', url: 'https://site.example', inputReady: true }
  state.mayUse = false
  state.invoke.mockImplementation(async (method: string) => (method === 'hostBrowser.list' ? [tab] : null))
  RenderBrowser()
  await flush()
  RenderBrowser()
  await flush()
  const tree = nodes(RenderBrowser())
  expect(tree.find((node) => node.type === ControlBar)!.props.bar.action).toBeNull()
  expect(tree.find((node) => node.type === 'permission')!.props.permission).toBe('browser')
})

it('closes the only host browser page from the toolbar, and leaves closing to the strip with two pages', async () => {
  const only = { id: 'only', generation: 1, controller: null, url: 'https://only.example', inputReady: true }
  let tabs: unknown[] = [only]
  state.invoke.mockImplementation(async (method: string) => (method === 'hostBrowser.list' ? tabs : null))
  RenderBrowser()
  await flush()
  RenderBrowser()
  await flush()
  const toolbar = () => nodes(nodes(RenderBrowser()).find((node) => node.type === 'form'))
  const close = toolbar().find((node) => node.props['aria-label'] === 'Close tab')!
  expect(close.props).toMatchObject({ type: 'button', title: 'Close tab', size: 'icon-sm', variant: 'ghost' })
  close.props.onClick()
  await flush()
  expect(state.invoke).toHaveBeenCalledWith('hostBrowser.close', 'task', 'only')
  tabs = [only, { ...only, id: 'second', url: 'https://second.example' }]
  RenderBrowser()
  await vi.advanceTimersByTimeAsync(5000)
  RenderBrowser()
  await flush()
  expect(nodes(RenderBrowser()).some((node) => node.props.role === 'tablist')).toBe(true)
  expect(toolbar().some((node) => node.props['aria-label'] === 'Close tab')).toBe(false)
})

it('sends a press that moves as a drag, the other buttons as their clicks, and where the pointer scrolls', async () => {
  const tab = {
    id: 'tab',
    generation: 1,
    controller: 'human',
    url: 'https://site.example',
    inputReady: true,
    canDrag: true,
  }
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'hostBrowser.list') return [tab]
    if (method === 'hostBrowser.take') return tab
    if (method === 'hostBrowser.nextFrame')
      return { mimeType: 'image/jpeg', data: 'image', width: 100, height: 100, sequence: 1, page: PAGE }
    return null
  })
  RenderBrowser()
  await flush()
  RenderBrowser()
  await flush()
  let tree = nodes(RenderBrowser())
  tree.find((node) => node.type === ControlBar)!.props.onTake()
  await flush()
  RenderBrowser()
  await flush()
  tree = nodes(RenderBrowser())
  const picture = tree.find((node) => node.type === 'img')!
  ;(picture.props.ref as { current: unknown }).current = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }),
  }
  const at = (x: number, y: number, button = 0) => ({
    clientX: x,
    clientY: y,
    button,
    detail: 1,
    pointerId: 1,
    preventDefault() {},
    currentTarget: {},
  })
  picture.props.onPointerDown(at(20, 50))
  picture.props.onPointerUp(at(120, 50))
  picture.props.onClick(at(120, 50))
  await flush()
  picture.props.onContextMenu(at(100, 25, 2))
  await flush()
  expect(
    state.invoke.mock.calls.filter(([method]) => method === 'hostBrowser.input').map((call) => call.at(-1)),
  ).toEqual([
    { kind: 'drag', x: 0.1, y: 0.5, toX: 0.6, toY: 0.5, on: PAGE },
    { kind: 'click', x: 0.5, y: 0.25, button: 'right', clickCount: 1, on: PAGE },
  ])
})

it('sends the first click on a page nobody uses straight to it, with nothing to take over first', async () => {
  const tab = {
    id: 'tab',
    generation: 4,
    controller: 'none',
    free: true,
    url: 'https://site.example',
    inputReady: false,
  }
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'hostBrowser.list') return [tab]
    if (method === 'hostBrowser.nextFrame')
      return { mimeType: 'image/jpeg', data: 'image', width: 100, height: 100, sequence: 1 }
    return null
  })
  for (let i = 0; i < 3; i++) {
    RenderBrowser()
    await flush()
  }
  const page = nodes(RenderBrowser()).find((node) => node.props['aria-label'] === 'Page')!
  const element = { addEventListener: vi.fn(), removeEventListener: vi.fn() }
  page.props.ref(element)
  const wheel = element.addEventListener.mock.calls[0]![1] as (event: unknown) => void
  wheel({ preventDefault: vi.fn(), deltaX: 0, deltaY: 10 })
  await flush()
  const methods = state.invoke.mock.calls.map(([method]) => method)
  expect(methods).toContain('hostBrowser.input')
  expect(methods).not.toContain('hostBrowser.take')
})

it('has one Take over, in the toolbar, with a page dialog, an error, a download and a refused click at once', async () => {
  const tab = { id: 'tab', generation: 4, controller: 'agent', url: 'https://site.example', inputReady: false }
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'hostBrowser.list') return [tab]
    if (method === 'hostBrowser.dialog') return { id: 'd', type: 'confirm', message: 'Leave this page?' }
    if (method === 'hostBrowser.nextFrame') throw new Error('Browser operation failed.')
    if (method === 'hostBrowser.frame') throw new Error('Browser operation failed.')
    return null
  })
  for (let i = 0; i < 4; i++) {
    RenderBrowser()
    await flush()
  }
  const page = nodes(RenderBrowser()).find((node) => node.props['aria-label'] === 'Page')!
  // Typed on, as a keyboard user would: it is reachable, and it answers in the bar.
  expect(page.props.tabIndex).toBe(0)
  const event = { key: 'a', nativeEvent: {}, target: page, currentTarget: page, preventDefault: vi.fn() }
  page.props.onKeyDown(event)
  const tree = nodes(RenderBrowser())
  const bars = tree.filter((node) => node.type === ControlBar)
  expect(bars).toHaveLength(1)
  expect(bars[0]!.props).toMatchObject({ nudged: true, bar: { status: 'Agent is using this page', action: 'take' } })
  const buttons = tree.filter((node) => node.type === 'Button').map((node) => node.props.children)
  expect(buttons).not.toContain('Take over')
  const said = tree.filter((node) => typeof node.props.children === 'string').map((node) => node.props.children)
  expect(said).toContain('To answer it yourself, take over in the toolbar first.')
  expect(buttons).not.toContain('OK')
  expect(tree.find((node) => node.type === HostBrowserDownloads)!.props.held).toBe(true)
  expect(state.invoke.mock.calls.map(([method]) => method)).not.toContain('hostBrowser.input')
})

it('shows the start page for a new tab, runs nothing for it, and opens its first address in it', async () => {
  const tab = { id: 'tab', generation: 4, controller: 'agent', url: 'https://site.example', inputReady: false }
  state.invoke.mockImplementation(async (method: string, _task: string, url: string) => {
    if (method === 'hostBrowser.list') return [tab]
    if (method === 'hostBrowser.open') return { tab: { ...tab, id: 'new', url } }
    return null
  })
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      RenderBrowser()
      await flush()
    }
    return nodes(RenderBrowser())
  }
  let tree = await settle()
  expect(tree.some((node) => node.type === 'start')).toBe(false)
  tree.find((node) => node.props['aria-label'] === 'New browser tab')!.props.onClick()
  tree = await settle()
  expect(tree.filter((node) => node.type === 'blank')).toHaveLength(1)
  const methods = () => state.invoke.mock.calls.map(([method]) => method)
  expect(methods()).not.toContain('hostBrowser.open')
  tree.find((node) => node.type === 'start')!.props.onOpen('http://localhost:3000', 'work')
  await flush()
  expect(state.invoke).toHaveBeenCalledWith('hostBrowser.open', 'task', 'http://localhost:3000', 'work')
  expect(methods()).not.toContain('hostBrowser.navigate')
})

it('clears a failed action’s message once a page loads, and Retry repeats that action', async () => {
  const tab = {
    id: 'tab',
    url: 'https://a.test/',
    title: 'A',
    controller: 'human',
    controlledHere: true,
    inputReady: true,
  }
  let loads = 1
  const moves: string[] = []
  state.invoke.mockImplementation(async (method: string, ...args: any[]) => {
    if (method === 'hostBrowser.list') return [{ ...tab, generation: 1, loads }]
    if (method === 'hostBrowser.nextFrame') return new Promise(() => {})
    if (method !== 'hostBrowser.history') return null
    moves.push(args[2])
    throw new Error('Nothing answers at a.test. Is the server running?')
  })
  const draw = async () => {
    RenderBrowser()
    await flush()
    return nodes(RenderBrowser())
  }
  const button = (tree: Node[], label: string) =>
    tree.find((node) => node.type === 'Button' && [node.props['aria-label'], node.props.children].includes(label))
  let tree = await draw()
  // The picture never came, and the toolbar still works.
  expect(button(tree, 'Forward')!.props.disabled).toBe(false)
  button(tree, 'Forward')!.props.onClick()
  await flush()
  tree = await draw()
  button(tree, 'Retry')!.props.onClick()
  await flush()
  expect(moves).toEqual(['forward', 'forward'])
  await vi.advanceTimersByTimeAsync(800)
  expect(button(await draw(), 'Retry')).toBeDefined()
  loads++
  await vi.advanceTimersByTimeAsync(800)
  expect(button(await draw(), 'Retry')).toBeUndefined()
  // A load the person replaced with another is no failure.
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'hostBrowser.list') return [{ ...tab, generation: 1, loads }]
    if (method === 'hostBrowser.history') throw new Error('page.reload: net::ERR_ABORTED')
    return null
  })
  button(await draw(), 'Reload')!.props.onClick()
  await flush()
  expect(button(await draw(), 'Retry')).toBeUndefined()
})
