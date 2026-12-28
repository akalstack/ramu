import { afterEach, beforeEach, expect, it, vi } from 'vitest'
type Slot = { current?: unknown; deps?: unknown[]; value?: unknown; cleanup?: void | (() => void) }
// Hooks keep their state between renders of one mount, so a test can render, let effects load tabs, and render again.
const state = vi.hoisted(() => ({
  cursor: 0,
  slots: [] as Slot[],
  effects: [] as (() => void)[],
  invoke: vi.fn(),
  closeView: vi.fn(),
}))
const changed = (previous: Slot | undefined, deps: unknown[]) =>
  !previous || deps.some((dep, i) => dep !== previous.deps?.[i])
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useRef: (value: unknown) => (state.slots[state.cursor++] ??= { current: value }),
  useState: (value: unknown) => {
    const slot = (state.slots[state.cursor++] ??= { value: typeof value === 'function' ? value() : value })
    return [
      slot.value,
      (next: unknown) => {
        slot.value = typeof next === 'function' ? next(slot.value) : next
      },
    ]
  },
  useCallback: (callback: unknown, deps: unknown[]) => {
    const index = state.cursor++
    if (changed(state.slots[index], deps)) state.slots[index] = { deps, value: callback }
    return state.slots[index]!.value
  },
  useEffect: (effect: () => void | (() => void), deps: unknown[]) => {
    const index = state.cursor++
    const previous = state.slots[index]
    if (changed(previous, deps))
      state.effects.push(() => {
        if (typeof previous?.cleanup === 'function') previous.cleanup()
        state.slots[index] = { deps, cleanup: effect() }
      })
  },
}))
vi.mock('../src/ipc', () => ({ ramu: { invoke: state.invoke, on: () => () => {} } }))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'host' }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ closeView: state.closeView }),
  useWorkspaceTask: () => ({ status: 'running' }),
}))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: {} }) }))
vi.mock('../src/views/searchEngine', () => ({ useSearchEngine: () => ({ template: 'https://search.test/?q=%s' }) }))
vi.mock('../src/components/desktop-button', () => ({ Button: 'button' }))
vi.mock('../src/components/desktop-input', () => ({ Input: 'input' }))
vi.mock('../src/views/BrowserTabChip', () => ({ BrowserTabChip: 'tab', BlankTabChip: 'blank-tab' }))
vi.mock('../src/views/BrowserStart', () => ({ BrowserStart: 'start' }))
vi.mock('../src/views/browserStartFocus', () => ({ focusAddress() {} }))
import { Children, isValidElement, type ReactElement } from 'react'
import { BrowserDownloads } from '../src/views/BrowserDownloads'
import { LocalBrowserView as BrowserView } from '../src/views/BrowserView'
import { ControlBar } from '../src/views/ControlBar'
import { requestBrowserNavigation, takeBrowserNavigation } from '../src/views/browserNavigation'

const render = (url?: string, visible = true) => {
  state.cursor = 0
  return BrowserView({ taskId: 'thread', view: { kind: 'browser', id: 'view', url }, visible })
}
const flush = () => {
  for (const effect of state.effects.splice(0)) effect()
}
const unmount = () => {
  state.effects = []
  for (const slot of state.slots.splice(0)) if (typeof slot?.cleanup === 'function') slot.cleanup()
}
const mount = (url?: string, visible = true) => {
  unmount()
  render(url, visible)
  flush()
}
const settle = async () => {
  for (let n = 0; n < 10; n++) await Promise.resolve()
}
const descendants = (node: unknown): ReactElement<Record<string, unknown>>[] => {
  if (!isValidElement<Record<string, unknown>>(node)) return []
  return [node, ...Children.toArray(node.props.children as never).flatMap(descendants)]
}
const toolbarOf = (tree: unknown) => descendants(descendants(tree).find((node) => node.type === 'form'))
beforeEach(() => {
  state.closeView.mockReset()
  state.invoke
    .mockReset()
    .mockImplementation(async (method) =>
      method === 'browser.list' ? [] : { tab: { id: 'native', url: 'https://clicked.test' } },
    )
  takeBrowserNavigation('view', 'thread')
})
afterEach(unmount)

it('does not create a browser page for an empty pane or a saved address', async () => {
  mount('https://saved.test')
  await settle()
  expect(state.invoke.mock.calls.every(([method]) => method === 'browser.list')).toBe(true)
  mount()
  await settle()
  expect(state.invoke).not.toHaveBeenCalledWith(
    'browser.open',
    expect.anything(),
    expect.anything(),
    expect.anything(),
    expect.anything(),
  )
})
it('loads a clicked link once, while saved state alone never supplies navigation intent', async () => {
  requestBrowserNavigation('view', 'thread', 'https://clicked.test')
  mount('https://saved.test')
  await settle()
  expect(state.invoke).toHaveBeenCalledWith('browser.open', 'host', 'thread', 'https://clicked.test', 'default')
  expect(takeBrowserNavigation('view', 'thread')).toBeUndefined()
  expect(state.invoke.mock.calls.filter(([method]) => method === 'browser.open')).toHaveLength(1)
})
it('keeps an explicit link queued while its pane is hidden', async () => {
  requestBrowserNavigation('view', 'thread', 'https://clicked.test')
  mount('https://saved.test', false)
  await settle()
  expect(state.invoke).not.toHaveBeenCalled()
  expect(takeBrowserNavigation('view', 'thread')).toBe('https://clicked.test')
})

it('does not let another thread consume an explicit link for a shared pane', () => {
  requestBrowserNavigation('view', 'thread', 'https://clicked.test')
  expect(takeBrowserNavigation('view', 'other-thread')).toBeUndefined()
  expect(takeBrowserNavigation('view', 'thread')).toBe('https://clicked.test')
})

it('keeps downloads in the toolbar, and needs no New tab while the pane is one', async () => {
  unmount()
  const tree = render()
  const controls = toolbarOf(tree)
  expect(controls.some((node) => node.type === BrowserDownloads)).toBe(true)
  // No page, or one page, needs no strip of its own under the pane's Browser tab.
  expect(descendants(tree).some((node) => node.props.role === 'tablist')).toBe(false)
  // With no page there is nothing to close.
  expect(controls.some((node) => node.props['aria-label'] === 'Close tab')).toBe(false)
  expect(controls.some((node) => node.props['aria-label'] === 'New browser tab')).toBe(false)
})

const page = (id: string, controller: 'human' | 'agent' | null = 'human') => ({
  id,
  hostId: 'host',
  threadId: 'thread',
  url: `https://${id}.test`,
  title: id,
  controller,
  inputReady: true,
})
const showing = async (tabs: ReturnType<typeof page>[]) => {
  state.invoke.mockImplementation(async (method) => (method === 'browser.list' ? tabs : null))
  mount()
  await settle()
  render()
  flush()
  await settle()
  return render()
}

it('closes the only page from the toolbar, which closes the pane with it', async () => {
  const controls = toolbarOf(await showing([page('only')]))
  const close = controls.find((node) => node.props['aria-label'] === 'Close tab')!
  expect(close.props).toMatchObject({ type: 'button', title: 'Close tab', size: 'icon-sm', variant: 'ghost' })
  // It sits next to New tab, as the strip's close would beside its tabs.
  const newTab = controls.findIndex((node) => node.props['aria-label'] === 'New browser tab')
  expect(controls.indexOf(close)).toBeGreaterThan(newTab)
  ;(close.props.onClick as () => void)()
  await settle()
  expect(state.invoke).toHaveBeenCalledWith('browser.close', 'host', 'thread', 'only')
  expect(state.closeView).toHaveBeenCalledWith('thread', 'view')
})

it('asks before closing the only page while the agent is using it', async () => {
  const controls = toolbarOf(await showing([page('only', 'agent')]))
  ;(controls.find((node) => node.props['aria-label'] === 'Close tab')!.props.onClick as () => void)()
  await settle()
  expect(state.invoke).not.toHaveBeenCalledWith('browser.close', 'host', 'thread', 'only')
  const dialog = descendants(render()).find((node) => node.props.confirmLabel === 'Close tab')
  expect(dialog).toBeDefined()
})

it('leaves closing to the tab strip once there are two pages', async () => {
  const tree = await showing([page('first'), page('second')])
  expect(descendants(tree).some((node) => node.props.role === 'tablist')).toBe(true)
  expect(toolbarOf(tree).some((node) => node.props['aria-label'] === 'Close tab')).toBe(false)
})

it('has one Take over, in the toolbar, with a page dialog, an error and a refused click at once', async () => {
  let tab = { ...page('held', 'agent'), inputReady: false }
  const answers: Record<string, unknown> = {
    'browser.dialog': { id: 'd', type: 'confirm', message: 'Leave this page?' },
  }
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'browser.list') return [tab]
    if (method === 'browser.back') throw new Error('Browser operation failed.')
    return answers[method] ?? null
  })
  mount()
  await settle()
  render()
  flush()
  await settle()
  render()
  flush()
  await settle()
  // The page is a native view: its refused click arrives with the tab.
  tab = { ...tab, blockedAt: 5 } as typeof tab
  const back = toolbarOf(render()).find((node) => node.props['aria-label'] === 'Back')!
  ;(back.props.onClick as () => void)()
  await settle()
  const tree = descendants(render())
  const bars = tree.filter((node) => node.type === ControlBar)
  expect(bars).toHaveLength(1)
  expect(bars[0]!.props.bar).toMatchObject({ status: 'Agent is using this page', action: 'take' })
  expect(tree.some((node) => node.type === 'button' && node.props.children === 'Take over')).toBe(false)
  expect(tree.some((node) => node.props.children === 'To answer it yourself, take over in the toolbar first.')).toBe(
    true,
  )
  // The error keeps a strip and a step of its own.
  expect(tree.some((node) => node.props.children === 'The page did not load. Try again.')).toBe(true)
  expect(tree.some((node) => node.type === 'button' && node.props.children === 'Retry')).toBe(true)
  expect(tree.find((node) => node.type === BrowserDownloads)!.props.human).toBeFalsy()
})

it('a refusal because someone else has the page makes the bar stand out instead of adding a message', async () => {
  await showing([page('held', 'agent')])
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'browser.back') throw new Error('Take over before changing this page.')
    return method === 'browser.list' ? [page('held', 'agent')] : null
  })
  const back = toolbarOf(render()).find((node) => node.props['aria-label'] === 'Back')!
  ;(back.props.onClick as () => void)()
  await settle()
  const tree = descendants(render())
  expect(tree.find((node) => node.type === ControlBar)!.props.nudged).toBe(true)
  expect(tree.some((node) => node.props.role === 'alert')).toBe(false)
})

it('opens a new tab as the start page, whose first address opens in it, with nothing running until then', async () => {
  const add = toolbarOf(await showing([page('only')])).find((node) => node.props['aria-label'] === 'New browser tab')!
  ;(add.props.onClick as () => void)()
  await settle()
  render()
  flush()
  await settle()
  let tree = descendants(render())
  // The list was read again and the pane stays on the new tab, listed beside the other.
  expect(tree.filter((node) => node.type === 'tab').map((node) => node.props.active)).toEqual([false])
  expect(tree.some((node) => node.type === 'blank-tab')).toBe(true)
  expect(tree.some((node) => node.type === ControlBar)).toBe(false)
  expect(state.invoke.mock.calls.some(([method]) => method === 'browser.open')).toBe(false)

  const start = tree.find((node) => node.type === 'start')!
  ;(start.props.onProfile as (id: string) => void)('work')
  state.invoke.mockImplementation(async (method) =>
    method === 'browser.list'
      ? [page('only'), page('fresh')]
      : method === 'browser.open'
        ? { tab: page('fresh') }
        : null,
  )
  const picked = descendants(render()).find((node) => node.type === 'start')!
  ;(picked.props.onOpen as (url: string) => void)('https://fresh.test')
  await settle()
  expect(state.invoke).toHaveBeenCalledWith('browser.open', 'host', 'thread', 'https://fresh.test', 'work')
  tree = descendants(render())
  expect(tree.some((node) => node.type === 'start' || node.type === 'blank-tab')).toBe(false)
})

it('closing the new tab goes back to the thread’s last one', async () => {
  const add = toolbarOf(await showing([page('only')])).find((node) => node.props['aria-label'] === 'New browser tab')!
  ;(add.props.onClick as () => void)()
  await settle()
  const blank = descendants(render()).find((node) => node.type === 'blank-tab')!
  ;(blank.props.onClose as () => void)()
  await settle()
  expect(descendants(render()).some((node) => node.type === 'start')).toBe(false)
  expect(state.invoke.mock.calls.some(([method]) => method === 'browser.close')).toBe(false)
})
