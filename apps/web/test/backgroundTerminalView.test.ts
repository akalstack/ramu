import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TerminalView } from '../src/views/TerminalView'

const control = vi.hoisted(() => ({
  viewer: false,
  active: false,
  addons: [] as string[],
  status: 'connected',
  refs: [] as { current: unknown }[],
  cursor: 0,
  recovery: undefined as (() => unknown) | undefined,
  effects: [] as (() => unknown)[],
  cleanups: [] as (() => void)[],
  input: (_data: string) => {},
  data: (_chunk: { id: string; data: string; cursor: number }) => {},
  exit: (_code: number) => {},
  errors: [] as unknown[],
  writes: [] as string[],
  options: {} as { disableStdin?: boolean },
  invoke: vi.fn(),
  onExit: vi.fn(),
  openFile: vi.fn(),
  created: {} as { linkHandler?: { activate(event: unknown, uri: string): void } },
  linkProvider: undefined as
    { provideLinks(line: number, callback: (links: TerminalLink[] | undefined) => void): void } | undefined,
  lines: [] as string[],
}))
interface TerminalLink {
  text: string
  range: { start: { x: number; y: number }; end: { x: number; y: number } }
  activate(event: unknown, text: string): void
}
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useRef: (current: unknown) => (control.refs[control.cursor++] ??= { current }),
  useState: (value: unknown) => [value, (next: unknown) => control.errors.push(next)],
  useEffect: (effect: () => unknown, deps: unknown[]) => {
    control.effects.push(effect)
    if (deps.length === 2 && typeof deps[0] === 'boolean' && !control.recovery) control.recovery = effect
  },
}))
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    constructor(options: typeof control.created) {
      control.created = options
    }
    options = control.options
    buffer = {
      active: {
        type: 'normal',
        getLine: (row: number) =>
          row < control.lines.length ? { isWrapped: false, translateToString: () => control.lines[row]! } : undefined,
      },
      normal: { baseY: 0, cursorY: 0, getLine: () => undefined },
    }
    parser = { registerOscHandler: () => ({ dispose() {} }) }
    registerMarker() {
      return undefined
    }
    attachCustomKeyEventHandler() {}
    registerLinkProvider(provider: typeof control.linkProvider) {
      control.linkProvider = provider
      return { dispose() {} }
    }
    cols = 80
    rows = 24
    open() {}
    loadAddon(addon: { name?: string }) {
      if (addon.name) control.addons.push(addon.name)
    }
    dispose() {}
    focus() {}
    write(value: string) {
      control.writes.push(value)
    }
    onData(callback: (data: string) => void) {
      control.input = callback
      return { dispose() {} }
    }
    onResize() {
      return { dispose() {} }
    }
    onKey() {
      return { dispose() {} }
    }
    onSelectionChange() {
      return { dispose() {} }
    }
  },
}))
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() {}
  },
}))
vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: class {
    name = 'webgl'
    onContextLoss() {
      return { dispose() {} }
    }
    dispose() {}
  },
}))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({
    viewOnly: control.viewer,
    canWrite: () => !control.viewer && control.status === 'connected',
  }),
}))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: { terminalFontSize: 13 } }) }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ invoke: control.invoke, status: control.status }),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ workspaceOf: () => 'task' }),
  useHostRuntime: () => ({
    on: () => () => {},
    terminals: {
      allShells: () => [],
      beginOpening: () => () => {},
      forgetTerminal() {},
      shellOf() {},
      takeAdopted() {},
      trackTerminal() {},
      onData: (_id: string, callback: typeof control.data) => {
        control.data = callback
        return () => {}
      },
      onExit: (_id: string, callback: (code: number) => void) => {
        control.exit = callback
        return () => {}
      },
    },
  }),
}))
vi.mock('../src/ipc', () => ({ ramu: {} }))
vi.mock('../src/workspace/useOpenFileLink', () => ({ useOpenFileLink: () => control.openFile }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: (error: unknown) => String(error) }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text }))
vi.mock('../src/theme/themes', () => ({
  isCustomTheme: () => false,
  effectiveTheme: () => ({}),
  useEffectiveTheme: () => ({}),
  codeFontFamily: () => 'monospace',
}))
vi.mock('../src/appearance', () => ({ resolvedAppearance: () => 'dark', useResolvedAppearance: () => 'dark' }))
const observer = class {
  observe() {}
  disconnect() {}
}
beforeEach(() => {
  control.viewer = false
  control.active = false
  control.addons = []
  control.status = 'connected'
  control.refs = []
  control.cursor = 0
  control.recovery = undefined
  control.effects = []
  control.cleanups = []
  control.errors = []
  control.writes = []
  control.options = {}
  control.invoke.mockReset()
  control.onExit.mockReset()
  control.openFile.mockReset()
  control.created = {}
  control.linkProvider = undefined
  control.lines = []
  vi.stubGlobal('document', { querySelector: () => null, documentElement: {} })
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('MutationObserver', observer)
  vi.stubGlobal('ResizeObserver', observer)
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(() => {
  for (const cleanup of control.cleanups.reverse()) cleanup()
  vi.unstubAllGlobals()
})
function RenderTerminal() {
  control.cursor = 0
  TerminalView({
    taskId: 'task',
    repoId: null,
    label: 'Background command',
    active: control.active,
    viewId: 'view',
    backgroundId: 'command',
    onExit: control.onExit,
  })
}
async function mount() {
  RenderTerminal()
  for (const effect of control.effects) {
    const cleanup = effect()
    if (typeof cleanup === 'function') control.cleanups.push(cleanup as () => void)
  }
  // Flush the actual asynchronous attachment chain without mounting an unrelated shell.
  await new Promise((resolve) => setTimeout(resolve, 0))
}

it('reattaches exact saved output read-only without launching a shell or forwarding keystrokes', async () => {
  control.invoke.mockImplementation(async (method: string) => {
    if (method === 'term.snapshot') return { output: 'saved-tail', cursor: 500, exited: true }
    if (method === 'term.list')
      return [{ id: 'command', taskId: 'task', repoId: null, cwd: '/checkout', exited: true, background: true }]
    throw new Error(`Unexpected ${method}`)
  })
  await mount()
  expect(control.writes.join('')).toContain('saved-tail')
  expect(control.writes.join('')).toContain('Older output was truncated')
  expect(control.writes.join('')).toContain('no live terminal is attached')
  expect(control.options.disableStdin).toBe(true)
  control.input('must-not-run\r')
  expect(control.invoke.mock.calls.some(([method]) => method === 'term.write' || method === 'term.open')).toBe(false)
})

it('does not replace a missing background command with a shell, including another thread’s ID', async () => {
  control.invoke.mockImplementation(async (method: string) => {
    if (method === 'term.snapshot') return { output: 'do not show', cursor: 11, exited: true }
    if (method === 'term.list') return []
    throw new Error(`Unexpected ${method}`)
  })
  await mount()
  expect(control.errors.some((error) => String(error).includes('No shell was started'))).toBe(true)
  expect(control.writes.join('')).not.toContain('do not show')
  expect(control.invoke.mock.calls.some(([method]) => method === 'term.open')).toBe(false)
})

it('keeps a background command’s final output visible when its live process exits', async () => {
  control.invoke.mockImplementation(async (method: string) => {
    if (method === 'term.snapshot') return { output: 'running', cursor: 7, exited: false }
    if (method === 'term.list')
      return [{ id: 'command', taskId: 'task', repoId: null, cwd: '/checkout', exited: false, background: true }]
    return undefined
  })
  await mount()
  control.exit(0)
  expect(control.options.disableStdin).toBe(true)
  expect(control.onExit).not.toHaveBeenCalled()
  expect(control.writes.join('')).toContain('Exit code')
})

it('advances the replay cursor across live output and marks a stream gap instead of duplicating it', async () => {
  control.invoke.mockImplementation(async (method: string) => {
    if (method === 'term.snapshot') return { output: 'ab', cursor: 2, exited: false }
    if (method === 'term.list')
      return [{ id: 'command', taskId: 'task', repoId: null, cwd: '/checkout', exited: false, background: true }]
    return undefined
  })
  await mount()
  control.data({ id: 'command', data: 'cd', cursor: 4 })
  control.data({ id: 'command', data: 'cd', cursor: 4 })
  control.data({ id: 'command', data: 'gh', cursor: 8 })
  expect(control.writes.filter((chunk) => chunk === 'cd')).toHaveLength(1)
  expect(control.writes.some((chunk) => chunk.includes('Older output was truncated'))).toBe(true)
  expect(control.writes.at(-1)).toBe('gh')
})

it('refuses retained terminal input after viewer access replaces full access', async () => {
  control.invoke.mockImplementation(async (method: string) => {
    if (method === 'term.snapshot') return { output: 'running', cursor: 7, exited: false }
    if (method === 'term.list')
      return [{ id: 'command', taskId: 'task', repoId: null, cwd: '/checkout', exited: false, background: true }]
  })
  await mount()
  control.invoke.mockClear()
  control.viewer = true
  control.input('must-not-run\r')
  expect(control.invoke).not.toHaveBeenCalled()
})
it('does not read or attach a terminal when mounted as a viewer', async () => {
  control.viewer = true
  await mount()
  expect(control.invoke).not.toHaveBeenCalled()
})

it('attaches an initially restricted tab after full access returns', async () => {
  control.viewer = true
  await mount()
  expect(control.invoke).not.toHaveBeenCalled()
  control.invoke.mockImplementation(async (method: string) => {
    if (method === 'term.snapshot') return { output: 'recovered', cursor: 9, exited: false }
    if (method === 'term.list')
      return [{ id: 'command', taskId: 'task', repoId: null, cwd: '/checkout', exited: false, background: true }]
  })
  control.viewer = false
  control.recovery = undefined
  RenderTerminal()
  ;(control.recovery as (() => unknown) | undefined)?.()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(control.writes.join('')).toContain('recovered')
  expect(control.invoke.mock.calls.some(([method]) => method === 'term.open')).toBe(false)
})

it('waits for a disconnected host before attaching a restored terminal tab', async () => {
  control.status = 'disconnected'
  await mount()
  expect(control.invoke).not.toHaveBeenCalled()
  control.invoke.mockImplementation(async (method: string) => {
    if (method === 'term.snapshot') return { output: 'after reconnect', cursor: 15, exited: false }
    if (method === 'term.list')
      return [{ id: 'command', taskId: 'task', repoId: null, cwd: '/checkout', exited: false, background: true }]
  })
  control.status = 'connected'
  control.recovery = undefined
  RenderTerminal()
  ;(control.recovery as (() => unknown) | undefined)?.()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(control.writes.join('')).toContain('after reconnect')
})

it('links printed addresses at once and paths only once the host finds them, and opens each where it belongs', async () => {
  const open = vi.fn()
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {}, open })
  control.invoke.mockImplementation(async (method: string, ...args: unknown[]) => {
    if (method === 'term.snapshot') return { output: '', cursor: 0, exited: true }
    if (method === 'term.list')
      return [{ id: 'command', taskId: 'task', repoId: null, cwd: '/checkout', exited: true, background: true }]
    if (method === 'files.resolveLink')
      return args[1] === 'src/a.ts:3' ? { repoId: 'repo', path: 'src/a.ts', line: 3 } : null
    throw new Error(`Unexpected ${method}`)
  })
  control.lines = ['see https://a.dev/x then src/a.ts:3 and/or']
  await mount()
  const links = await new Promise<TerminalLink[] | undefined>((resolve) =>
    control.linkProvider!.provideLinks(1, resolve),
  )
  expect(links?.map((link) => [link.text, link.range])).toEqual([
    ['https://a.dev/x', { start: { x: 5, y: 1 }, end: { x: 19, y: 1 } }],
    ['src/a.ts:3', { start: { x: 26, y: 1 }, end: { x: 35, y: 1 } }],
  ])
  links![0]!.activate({}, links![0]!.text)
  links![1]!.activate({}, links![1]!.text)
  expect(open).toHaveBeenCalledWith('https://a.dev/x', '_blank', 'noopener,noreferrer')
  expect(control.openFile).toHaveBeenCalledWith('src/a.ts:3')

  // OSC 8 hyperlinks: web pages and local files, whatever host `ls` names; other schemes open nothing.
  control.created.linkHandler!.activate({}, 'file://laptop/Users/me/My%20Notes.md')
  control.created.linkHandler!.activate({}, 'ssh://example.com')
  expect(control.openFile).toHaveBeenLastCalledWith('/Users/me/My Notes.md')
  expect(open).toHaveBeenCalledTimes(1)
})

it('starts the GPU after the terminal is on screen, and not for one closed before that', async () => {
  const frames = new Map<number, () => void>()
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.set(frames.size + 1, run).size)
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  const paint = async () => {
    for (const run of frames.values()) run()
    frames.clear()
    expect(control.addons).toHaveLength(attached)
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  let attached = 0
  control.active = true
  control.invoke.mockImplementation(async (method: string) => {
    if (method === 'term.list') return []
    if (method === 'term.snapshot') return { output: '', cursor: 0, exited: true }
    throw new Error(`Unexpected ${method}`)
  })
  await mount()
  expect(control.addons).toEqual([])
  await paint()
  expect(control.addons).toEqual(['webgl'])

  attached = 1
  const close = () => {
    for (const cleanup of control.cleanups.splice(0).reverse()) cleanup()
    control.refs = []
    control.effects = []
  }
  close()
  await mount()
  close()
  await paint()
  expect(control.addons).toEqual(['webgl'])
})
