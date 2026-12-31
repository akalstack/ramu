import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { BackgroundTerminalInfo } from '@ramu/shared/api'
import type { ThreadServer } from '@ramu/shared/servers'
import { backgroundCommands } from '@ramu/shared/chat/backgroundCommands'

const host = vi.hoisted(() => ({ offline: false }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, args: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(args[key] ?? '')),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ invoke: vi.fn(), id: 'host' }),
  useHostConnection: () => ({ offline: host.offline }),
}))
vi.mock('../src/ipc', () => ({ ramu: {} }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: vi.fn(), useWorkspace: vi.fn() }))
vi.mock('../src/composer/ComposerTraySection', async (original) => ({
  ...(await original<typeof import('../src/composer/ComposerTraySection')>()),
  ComposerTraySection: ({ title, count, children }: { title: string; count: number; children: unknown }) =>
    createElement('section', { title: `${title} ${count}` }, children as never),
}))
vi.mock('../src/views/agent/hooks/useElapsed', () => ({ useElapsed: () => null }))
vi.mock('../src/chat/CommandOutput', () => ({
  CommandOutput: ({ commandId }: { commandId: string }) => `provider output ${commandId}`,
  TerminalOutput: ({ termId, running }: { termId: string; running: boolean }) =>
    `terminal output ${termId} ${running ? 'live' : 'ended'}`,
}))
import { RunningSection } from '../src/chat/RunningSection'
import { CommandPanel } from '../src/views/agent/components/CommandPanel'

const terminal = (over: Partial<BackgroundTerminalInfo> = {}): BackgroundTerminalInfo => ({
  id: 't1',
  taskId: 'a',
  repoId: null,
  cwd: '/app',
  command: 'pnpm dev',
  state: 'running',
  startedAt: 20,
  endedAt: null,
  exitCode: null,
  cursor: 0,
  capabilities: { inspect: true, stop: true, forceStop: true, input: true },
  ...over,
})
const task = { agentId: 'b1', name: 'Run the tests', status: 'running', canStop: true, startedAt: 10 } as const
const threadServers = (servers: ThreadServer[] = []) => ({ hostId: 'host', servers, helpers: [], stop: vi.fn() })
const panel = (command = terminal(), props = {}) =>
  renderToStaticMarkup(
    createElement(CommandPanel, {
      command: backgroundCommands([command], [])[0]!,
      input: { command: 'pnpm dev', fields: [{ name: 'Folder', value: '/app' }] },
      stale: false,
      error: null,
      onStop: vi.fn(),
      onOpenTerminal: vi.fn(),
      ...props,
    }),
  )

beforeEach(() => {
  host.offline = false
})

it('lists both kinds together, by when they started and by what matters to a person', () => {
  const draw = (readOnly: boolean) =>
    renderToStaticMarkup(
      createElement(RunningSection, {
        servers: threadServers(),
        commands: backgroundCommands([terminal()], [{ ...task, awaited: true }]),
        stale: false,
        error: null,
        readOnly,
        onOpen: vi.fn(),
        onStop: vi.fn(),
      }),
    )
  const html = draw(false)
  expect(html).toContain('Running 2')
  expect(html.indexOf('Run the tests')).toBeLessThan(html.indexOf('pnpm dev'))
  expect(html).toContain('Agent is waiting')
  expect(html).toContain('Keeps running')
  expect(html).toContain('aria-label="Stop Run the tests"')
  expect(html).toContain('aria-label="Stop pnpm dev"')
  // Each is one row: its name in the UI font, never a code block, with Stop in the row's own trailing slot.
  expect(html).not.toContain('<code')
  expect(html.match(/<li class="composer-tray-row/g)).toHaveLength(2)
  expect(draw(true)).not.toContain('aria-label="Stop')
  host.offline = true
  expect(draw(false)).not.toContain('aria-label="Stop Run the tests"')
})

it('shows a server and its command as one row, servers first, with Open, Output and Stop', () => {
  const server = (port: number, owner: ThreadServer['owner'], name: string): ThreadServer => ({
    taskId: 'a',
    port,
    pid: port,
    host: '127.0.0.1',
    process: 'node',
    web: true,
    name,
    owner,
    orphaned: false,
  })
  const draw = (readOnly: boolean) =>
    renderToStaticMarkup(
      createElement(RunningSection, {
        servers: threadServers([
          server(5173, { kind: 'command', id: 't1', name: 'pnpm dev' }, 'Acme dashboard'),
          server(3000, { kind: 'agent', id: 'x', name: 'Claude' }, 'Docs'),
        ]),
        commands: backgroundCommands([terminal()], [task]),
        stale: false,
        error: null,
        readOnly,
        onOpen: vi.fn(),
        onStop: vi.fn(),
      }),
    )
  const html = draw(false)
  // Two servers and the tests: `pnpm dev` is the first server's own command.
  expect(html).toContain('Running 3')
  expect(html.match(/<li class="composer-tray-row/g)).toHaveLength(3)
  expect(html.indexOf('Acme dashboard')).toBeLessThan(html.indexOf('Docs'))
  expect(html.indexOf('Docs')).toBeLessThan(html.indexOf('Run the tests'))
  expect(html).toContain('localhost:5173')
  expect(html).toContain('aria-label="Open output: pnpm dev"')
  expect(html).toContain('aria-label="Stop pnpm dev"')
  expect(html).toContain('aria-label="Stop localhost:3000"')
  expect(html).toContain('aria-label="Stop Run the tests"')
  expect(draw(true)).not.toContain('aria-label="Stop')
})

it('opens either kind with its input, output, state and Stop', () => {
  const html = panel()
  expect(html).toContain('>Folder</dt>')
  expect(html).toContain('/app')
  // Named for a screen reader; no headings on screen.
  expect(html).toContain('aria-label="Input"')
  expect(html).not.toContain('>Input<')
  expect(html).toContain('terminal output t1 live')
  expect(html).toContain('Keeps running')
  expect(html).toContain('aria-label="Stop pnpm dev"')
  expect(html).not.toContain('Force stop')
  expect(html).toContain('Open in terminal')
  const provider = panel(undefined, { command: backgroundCommands([], [task])[0], onOpenTerminal: undefined })
  expect(provider).toContain('provider output b1')
  expect(provider).toContain('aria-label="Stop Run the tests"')
  expect(provider).not.toContain('Open in terminal')
})

it('offers Force stop only while a stop is under way, and nothing to stop once it ended or for a viewer', () => {
  expect(panel(terminal({ state: 'stopping' }))).toContain('Force stop')
  expect(panel(terminal({ state: 'stopping' }), { readOnly: true })).not.toContain('Force stop')
  const ended = panel(terminal({ state: 'failed', exitCode: 2 }))
  expect(ended).toContain('Failed · Exit code 2')
  expect(ended).toContain('terminal output t1 ended')
  expect(ended).not.toContain('aria-label="Stop')
  expect(panel(undefined, { stale: true })).toContain('Last known · Keeps running')
})
