import { beforeEach, afterEach, expect, it, vi } from 'vitest'
const state = vi.hoisted(() => ({
  cursor: 0,
  slots: [] as any[],
  effects: [] as (() => void)[],
  turn: 'running',
  viewer: true,
  invoke: vi.fn(),
  openView: vi.fn(),
}))
vi.mock('../src/settings/DevicePermissions', () => ({ PermissionNeeded: 'permission', useMayUse: () => true }))
vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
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
vi.mock('../src/chat/openActionPlace', () => ({ takeWaitingScreen: () => false }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'host', invoke: state.invoke }),
  useHostConnection: () => ({ offline: false, connecting: false, name: 'host' }),
}))
vi.mock('../src/workspace/workspace', () => ({
  useHostRuntime: () => ({ on: () => () => {} }),
  onHostEvent: () => () => {},
  useHostTask: () => ({ status: state.turn }),
  useWorkspaceActions: () => ({ openView: state.openView }),
}))
vi.mock('../src/chat/screenTabs', async () => ({
  ...(await vi.importActual<typeof import('../src/chat/screenTabs')>('../src/chat/screenTabs')),
  useScreenShowing: () => false,
}))
vi.mock('@/components/ui/empty', () => ({
  Empty: 'Empty',
  EmptyHeader: 'div',
  EmptyMedia: 'div',
  EmptyTitle: 'h3',
}))
vi.mock('../src/composer/useHostWriteAccess', () => {
  const canWrite = () => !state.viewer
  return { useHostWriteAccess: () => ({ viewOnly: state.viewer, canWrite }) }
})
vi.mock('../src/chat/useComputerVideo', () => ({ useComputerVideo: () => ({ status: 'idle' }) }))
vi.mock('../src/composer/ComposerTraySection', () => ({ ComposerTraySection: 'section' }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage() {} }))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: { liveViewDesktop: true } }) }))
vi.mock('../src/liveView/liveViewStore', () => ({ floatLiveView: vi.fn() }))
vi.mock('../src/Menu', () => ({ Dropdown: 'Dropdown', Menu: 'Menu' }))
vi.mock('@/components/desktop-button', () => ({ Button: 'Button' }))
vi.mock('@/components/desktop-input', () => ({ Input: 'Input' }))
vi.mock('@/components/ui/dialog', () => ({
  Dialog: 'Dialog',
  DialogContent: 'div',
  DialogDescription: 'p',
  DialogHeader: 'div',
  DialogTitle: 'h3',
}))
import { AgentOutline } from '../src/chat/AgentPointer'
import { ControlBar, ControlButton, ScreenHeader } from '../src/views/ControlBar'
import { ComputerActivity, ComputerGrantDialog, ScreenView, useComputerActivity } from '../src/chat/ComputerActivity'
type Node = { type?: unknown; props: Record<string, any> }
const nodes = (value: unknown): Node[] =>
  !value || typeof value !== 'object'
    ? []
    : [value as Node, ...[(value as Node).props?.children].flat(Infinity).flatMap(nodes)]
const session = {
  generation: 1,
  target: { kind: 'display', id: 'display', name: 'Granted display' },
  runtime: { id: 'local' },
  controller: { kind: 'human' },
  handoffRequest: { deviceId: 'other' },
}
// Mirrors AgentView: the hook feeds both the tray row and the grant dialog in one render.
const Render = () => {
  state.cursor = 0
  const activity = useComputerActivity('task', true)
  const dialog = ComputerGrantDialog({ state: activity })
  const tray = ComputerActivity({ state: activity })
  // Each screen is a row of its own; drawn here in place, so a test reads what is on screen.
  const rows = nodes(tray).flatMap((node) =>
    typeof node.type === 'function' && node.type.name === 'ScreenActivity'
      ? [(node.type as (props: Record<string, unknown>) => unknown)(node.props)]
      : [],
  )
  return { tray: tray && { props: { children: rows } }, dialog }
}
const RenderActivity = () => Render().tray
const listeners = () =>
  (window.addEventListener as ReturnType<typeof vi.fn>).mock.calls
    .filter(([name]) => name === 'ramu:open-computer')
    .map(([, listener]) => listener as (event: unknown) => void)
const askToOpen = () => listeners().forEach((listener) => listener({ detail: { taskId: 'task' } }))
const flush = async () => {
  state.effects.splice(0).forEach((run) => run())
  for (let i = 0; i < 10; i++) await Promise.resolve()
}
/** Each screen's ⋯ menu, drawn in place. */
const stopMenus = (tree: Node[]) =>
  tree
    .filter((node) => typeof node.type === 'function' && node.type.name === 'StopMenu')
    .map((node) => (node.type as (props: Record<string, unknown>) => Node)(node.props))
const RenderTab = (screen: 'computer' | 'device' = 'computer', visible = true) => {
  state.cursor = 0
  return ScreenView({ taskId: 'task', screen, visible }) as Node | null
}
/** The screen's workspace tab once it has read the thread's screens, drawn on its own from then on. */
const tabViewer = async (screen: 'computer' | 'device' = 'computer') => {
  RenderTab(screen)
  await flush()
  const viewer = RenderTab(screen)!
  expect((viewer.type as { name: string }).name).toBe('Viewer')
  for (const slot of state.slots) slot?.cleanup?.()
  state.slots = []
  state.effects = []
  return () => {
    state.cursor = 0
    return (viewer.type as (props: Record<string, unknown>) => unknown)(viewer.props)
  }
}
beforeEach(() => {
  vi.useFakeTimers()
  ;(window.addEventListener as ReturnType<typeof vi.fn>).mockClear()
  state.openView.mockReset()
  state.slots = []
  state.effects = []
  state.viewer = true
  state.invoke.mockReset().mockImplementation(async (method) => {
    if (method === 'computer.session') return session
    if (method === 'computer.status') return { runtime: { available: true } }
    if (method === 'computer.frame')
      return { data: 'AA', mimeType: 'image/png', width: 10, height: 10, capturedAt: Date.now(), generation: 1 }
  })
})
afterEach(() => {
  state.viewer = true
  for (const slot of state.slots) slot?.cleanup?.()
  vi.useRealTimers()
})
it('loads a granted viewer session without administrative reads and offers only viewing', async () => {
  RenderActivity()
  await flush()
  const tree = nodes(RenderActivity())
  expect(state.invoke.mock.calls.map(([method]) => method)).toEqual(['computer.session'])
  expect(tree.some((node) => node.props.children === 'View computer')).toBe(true)
  for (const label of ['Take over', 'Let agent continue', 'Stop computer use', 'Revoke access'])
    expect(tree.some((node) => node.props.children === label)).toBe(false)
})
it('opens the screen’s workspace tab from the tray row instead of drawing it there', async () => {
  RenderActivity()
  await flush()
  const tree = nodes(RenderActivity())
  expect(tree.some((node) => typeof node.type === 'function' && node.type.name === 'Viewer')).toBe(false)
  tree.find((node) => node.props.children === 'View computer')!.props.onClick()
  // The small picture opens the same tab.
  tree.find((node) => node.props.label === 'Open {0}')!.props.onOpen()
  expect(state.openView.mock.calls).toEqual([
    ['task', { kind: 'screen', screen: 'computer' }],
    ['task', { kind: 'screen', screen: 'computer' }],
  ])
})
it('keeps frame viewing but removes input and handoff controls inside the viewer', async () => {
  const RenderViewer = await tabViewer()
  RenderViewer()
  await flush()
  const tree = nodes(RenderViewer())
  expect(tree.some((node) => node.type === 'img')).toBe(true)
  expect(tree.some((node) => node.type === 'Input')).toBe(false)
  expect(tree.some((node) => typeof node.type === 'function' && node.type.name === 'HandoffNotice')).toBe(false)
  expect(tree.some((node) => node.props.children === 'Take over')).toBe(false)
  expect(state.invoke.mock.calls.every(([method]) => ['computer.session', 'computer.frame'].includes(method))).toBe(
    true,
  )
})
it('refuses a retained stop action after viewer access is confirmed', async () => {
  state.viewer = false
  RenderActivity()
  await flush()
  // Stopping the agent lives in the computer's ⋯ menu.
  const menu = stopMenus(nodes(RenderActivity()))[0]!
  const stop = menu.props.items.find((item: { key: string }) => item.key === 'stop-agent')
  state.viewer = true
  RenderActivity()
  state.invoke.mockClear()
  stop.onSelect()
  await flush()
  expect(state.invoke.mock.calls.some(([method]) => method === 'computer.stop')).toBe(false)
})
it('stays out of the tray while the thread has no computer, and opens the grant dialog when asked', async () => {
  state.viewer = false
  state.invoke.mockImplementation(async (method) => {
    if (method === 'computer.session') return null
    if (method === 'computer.status') return { runtime: { available: true }, apps: { available: false } }
  })
  Render()
  await flush()
  const idle = Render()
  expect(idle.tray).toBeNull()
  expect((idle.dialog as Node).props.open).toBe(false)
  askToOpen()
  Render()
  await flush()
  const asked = nodes(Render().dialog)
  expect(asked[0]!.props.open).toBe(true)
  const allow = asked.find((node) => node.props.children === 'Allow main display')!
  allow.props.onClick()
  await flush()
  expect(state.invoke).toHaveBeenCalledWith('computer.grant', 'task', { observe: true, input: true })
})
it('does not offer a grant to a view-only device', async () => {
  state.invoke.mockImplementation(async (method) => (method === 'computer.session' ? null : undefined))
  Render()
  await flush()
  askToOpen()
  const viewOnly = Render()
  expect(viewOnly.tray).toBeNull()
  expect((viewOnly.dialog as Node).props.open).toBe(false)
})

const device = {
  ...session,
  screen: 'test-device:task',
  target: { kind: 'display', id: 'phone', name: 'iPhone 17' },
  runtime: { id: 'test-device:task' },
}
const onHost = (screens: Record<string, unknown>) =>
  state.invoke.mockImplementation(async (method, screen) => {
    if (method === 'computer.session') return screens[screen] ?? null
    if (method === 'computer.status') return { runtime: { available: true } }
  })

it('shows the computer and the test device at once, each with a Stop that names only its own screen', async () => {
  state.viewer = false
  onHost({ task: { ...session, screen: 'task' }, 'test-device:task': device })
  Render()
  await flush()
  const tree = nodes(Render().tray)
  expect(tree.filter((node) => node.type === 'section').map((node) => node.props.title)).toEqual([
    'Computer',
    'Test device',
  ])
  const stops = stopMenus(tree).map((node) => node.props.items.find((item: { key: string }) => item.key === 'revoke'))
  expect(stops.map((item) => item.label)).toEqual(['Stop computer use', 'Stop using test device'])
  stops[1].onSelect()
  await flush()
  expect(state.invoke.mock.calls.filter(([method]) => method === 'computer.revoke')).toEqual([
    ['computer.revoke', 'test-device:task'],
  ])
})

it('opens the computer, never the test device, from the Computer button', async () => {
  state.viewer = false
  onHost({ task: device })
  Render()
  await flush()
  Render()
  await flush()
  askToOpen()
  const drawn = Render()
  // The device keeps its own row and tab; the button offers the computer, which is not shared yet.
  expect(state.openView).not.toHaveBeenCalled()
  expect((drawn.dialog as Node).props.open).toBe(true)
  await flush()
  nodes(Render().dialog)
    .find((node) => node.props.children === 'Allow main display')!
    .props.onClick()
  await flush()
  // Shared, it opens as the computer's tab beside the thread.
  expect(state.openView).toHaveBeenCalledWith('task', { kind: 'screen', screen: 'computer' })
})

it('draws the test device in its tab, and says so when a restored tab’s device has ended', async () => {
  state.viewer = false
  onHost({ task: device })
  // Hidden, the tab reads nothing.
  expect(RenderTab('device', false)).toBeNull()
  await flush()
  expect(state.invoke).not.toHaveBeenCalled()
  state.slots = []
  RenderTab('device')
  await flush()
  const viewer = RenderTab('device')!
  expect((viewer.type as { name: string }).name).toBe('Viewer')
  expect(viewer.props.taskId).toBe('test-device:task')
  // The thread's computer tab has nothing to show.
  for (const slot of state.slots) slot?.cleanup?.()
  state.slots = []
  RenderTab('computer')
  await flush()
  const empty = nodes(RenderTab('computer'))
  expect(empty.some((node) => node.props.children === 'This thread is not using the computer.')).toBe(true)
  expect(empty.some((node) => node.props.children === 'Share the computer')).toBe(true)
  // The device stopped: its tab stays and says so instead of showing a stale screen.
  for (const slot of state.slots) slot?.cleanup?.()
  state.slots = []
  onHost({})
  RenderTab('device')
  await flush()
  const ended = nodes(RenderTab('device'))
  expect(ended.some((node) => node.props.children === 'This thread is not using a test device.')).toBe(true)
  expect(ended.some((node) => node.props.children === 'Share the computer')).toBe(false)
})

it('sends a click refused for a stale picture once more while this device controls the screen, showing nothing', async () => {
  state.viewer = false
  const controlled = {
    ...session,
    handoffRequest: null,
    controller: { kind: 'human', deviceId: 'me' },
    controlledHere: true,
  }
  let generation = 1
  const sent: number[] = []
  state.invoke.mockImplementation(async (method, _screen, at) => {
    if (method === 'computer.session') return { ...controlled, generation }
    if (method === 'computer.status') return { runtime: { available: true } }
    if (method === 'computer.frame')
      return { data: 'AA', mimeType: 'image/png', width: 10, height: 10, capturedAt: Date.now(), generation: 1 }
    if (method === 'computer.input') {
      sent.push(at)
      if (at !== generation)
        throw new Error('Control changed since this action was prepared. Observe the screen again.')
    }
  })
  const RenderViewer = await tabViewer()
  RenderViewer()
  await flush()
  // Control left this device and came back before the picture caught up.
  generation = 2
  const keys = nodes(RenderViewer()).find((node) => node.type === 'Menu')!
  keys.props.items.find((item: { key: string }) => item.key === 'escape').onSelect()
  await flush()
  await flush()
  expect(sent).toEqual([1, 2])
  const problem = nodes(RenderViewer()).find(
    (node) => typeof node.type === 'function' && node.type.name === 'ComputerProblem',
  )!
  // Nothing to show: no failure reaches the problem line.
  expect(problem.props.failure).toBeNull()
})

/** The viewer's own controls, with the screen held by `controller` and everything that could add a second one. */
const controlled = async (
  over: Record<string, unknown>,
  screen: 'computer' | 'device' = 'computer',
  frames: 'shown' | 'failed' | 'awaited' = 'shown',
) => {
  state.viewer = false
  const held = { ...session, controller: { kind: 'agent', runId: 'r' }, handoffRequest: null, ...over }
  state.invoke.mockImplementation(async (method) => {
    if (method === 'computer.session') return held
    if (method === 'computer.status') return { runtime: { available: true } }
    if (method !== 'computer.frame') return
    if (frames === 'failed') throw new Error('The screen could not be captured.')
    if (frames === 'awaited') return new Promise(() => {})
    return { data: 'AA', mimeType: 'image/png', width: 10, height: 10, capturedAt: Date.now(), generation: 1 }
  })
  const RenderViewer = await tabViewer(screen)
  for (let i = 0; i < 3; i++) {
    RenderViewer()
    await flush()
  }
  const picture = nodes(RenderViewer()).find((node) => node.props.role === 'application')!
  expect(picture.props.tabIndex).toBe(0)
  picture.props.onPointerDown({ button: 0 })
  const tree = nodes(RenderViewer())
  const headers = tree.filter((node) => node.type === ScreenHeader)
  expect(headers).toHaveLength(1)
  // The header has the one status: nothing else on screen says it, or that the picture is on its way.
  const texts = tree.flatMap((node) => [node.props.children].flat()).filter((child) => typeof child === 'string')
  expect(texts).not.toContain(headers[0]!.props.bar.status)
  expect(tree.filter((node) => node.type === ControlButton).map((node) => node.props.bar)).toEqual([
    headers[0]!.props.bar,
  ])
  const words = tree.filter((node) => node.type === 'Button').map((node) => [node.props.children].flat().at(-1))
  expect(words).not.toContain('Take over')
  expect(words).not.toContain('Let agent continue')
  return { props: headers[0]!.props, words, outlined: tree.some((node) => node.type === AgentOutline) }
}
it('has one control for a computer, with Stop beside it, whatever else is on screen', async () => {
  const agent = await controlled({})
  expect(agent.props).toMatchObject({ nudged: true, bar: { status: 'Agent is using this screen', action: 'take' } })
  expect(agent.words).toContain('Stop the agent')
})
it('calls a test device a device, and needs no Stop beside it', async () => {
  const agent = await controlled({ ...device, controller: { kind: 'agent', runId: 'r' } }, 'device')
  expect(agent.props.bar).toMatchObject({ status: 'Agent is using this device', action: 'take' })
  expect(agent.words).not.toContain('Stop the agent')
})
it('outlines the picture while the agent has it', async () => {
  expect((await controlled({})).outlined).toBe(true)
})
it('has no outline on a screen in use on another device', async () => {
  const other = await controlled({ controller: { kind: 'human', deviceId: 'x' }, controlledHere: false })
  expect(other.outlined).toBe(false)
  expect(other.props.bar).toMatchObject({ status: 'In use on another device', tone: 'still', action: 'take' })
})
it('says only the wait while there is no picture, with nothing to take over', async () => {
  const waiting = await controlled({}, 'computer', 'awaited')
  expect(waiting.props.bar).toMatchObject({ status: 'Connecting…', tone: 'busy', action: null })
  expect(waiting.outlined).toBe(false)
})
it('says only what is wrong when the screen cannot be shown', async () => {
  const failed = await controlled({}, 'computer', 'failed')
  expect(failed.props.bar).toMatchObject({ status: 'Not available', tone: 'error', action: null })
})
it('never puts a control button in the tray row', async () => {
  state.viewer = false
  state.invoke.mockImplementation(async (method) => {
    if (method === 'computer.session') return { ...session, controller: { kind: 'agent', runId: 'r' } }
    if (method === 'computer.status') return { runtime: { available: true } }
  })
  RenderActivity()
  await flush()
  const tree = nodes(RenderActivity())
  expect(tree.some((node) => node.props.children === 'Agent is using this screen')).toBe(true)
  expect(tree.some((node) => node.type === ControlBar || node.props.children === 'Take over')).toBe(false)
})
