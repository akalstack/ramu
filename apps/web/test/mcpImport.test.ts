import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import type { FoundMcpServer } from '@ramu/shared/mcpUse'
import { ConnectionEditor } from '../src/connectors/ConnectionEditor'
import { ImportServers } from '../src/connectors/ImportServers'
import { McpServerDetail } from '../src/connectors/McpServerDetail'

const words = (text: string, values: Record<string, unknown> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? `{${key}}`))
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values?: Record<string, unknown>) => words(text, values),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/ipc', () => ({ ramu: { invoke: vi.fn() } }))
vi.mock('../src/settings/administerNote', () => ({ useAdminister: () => ({ note: '' }) }))
vi.mock('../src/connectors/ServerAccounts', () => ({ ServerAccounts: () => null }))
vi.mock('../src/connectors/SafetyCheck', () => ({ SafetyCheck: () => null }))
vi.mock('../src/connectors/toolSync', () => ({
  AvailableOn: () => null,
  RemoveElsewhere: () => null,
  useRemoveElsewhere: () => ({ before: async () => {} }),
}))
vi.mock('../src/Menu', () => ({
  Dialog: ({ title, children, confirmLabel }: { title: string; children: ReactNode; confirmLabel: string }) =>
    createElement('div', { title }, children, createElement('button', {}, confirmLabel)),
  Dropdown: ({ value }: { value: string }) => createElement('output', {}, `place:${value}`),
}))

const loginsOf = {
  'claude-code': [
    { id: 'work', name: 'Studio login' },
    { id: 'home', name: 'Home login' },
  ],
}
const server = (overrides: Partial<FoundMcpServer>): FoundMcpServer => ({
  key: 'a',
  name: 'docs',
  type: 'http',
  address: 'https://docs.example/mcp',
  agents: ['codex'],
  own: ['codex'],
  user: true,
  projects: [],
  sources: [{ scope: 'user', label: 'Codex', file: '~/.codex/config.toml', provider: 'codex', enabled: true }],
  keys: [],
  sameName: false,
  ...overrides,
})
const page = (element: ReactNode) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, element))
const dialog = (servers: FoundMcpServer[], start?: string) =>
  page(
    createElement(ImportServers, {
      found: { servers, diagnostics: [] },
      ...(start ? { start } : {}),
      projects: [{ id: 'p', name: 'Site' }] as never,
      chatApps: [],
      loginsOf,
      busy: false,
      failed: {},
      error: null,
      canAdminister: true,
      onCancel: () => {},
      onImport: () => {},
    }),
  )

it('says what importing does and tells servers with one name apart', () => {
  const html = dialog([
    server({ sameName: true }),
    server({ key: 'b', address: 'https://team.example/mcp', sameName: true, connectionId: 'c' }),
    server({ key: 'c', name: 'db', type: 'stdio', address: 'db [hidden]', blocked: 'Its address does not use HTTPS.' }),
  ])
  expect(html).toContain('The original files are not changed.')
  expect(html).toContain('https://docs.example/mcp')
  expect(html).toContain('https://team.example/mcp')
  expect(html.match(/>Imported</g)).toHaveLength(1)
  expect(html).toContain('Its address does not use HTTPS.')
  // Who uses them is asked once something is ticked.
  expect(html).not.toContain('All logins')
})

it('asks which agents and logins use a ticked server, and starts it out where it was found', () => {
  const html = dialog([server({ keys: ['API_KEY'], user: false, projects: [{ id: 'p', name: 'Site' }] })], 'a')
  expect(html).toContain('All logins')
  expect(html).toContain('Studio login')
  expect(html).toContain('place:p')
  expect(html).toContain('Needs API_KEY')
  expect(html).toContain('Keys stay in the original files.')
})

const entry: McpConnectorManagement['connections'][number] = {
  connection: {
    id: 'c',
    hostId: 'host',
    revision: '1',
    name: 'Docs',
    serviceAccountId: 'default',
    enabled: true,
    scope: { projectIds: [], hostWide: true },
    providers: ['claude-code'],
    logins: { 'claude-code': ['work', 'home'] },
    transport: { type: 'http', url: 'https://docs.example/mcp', headerSecretRefs: {} },
  },
  status: 'connected',
  checkedAt: null,
  granted: [{ provider: 'claude-code', accountId: 'work', tools: [{ name: 'read', approval: 'always' }] }],
}
const detail = (overrides: Partial<Parameters<typeof McpServerDetail>[0]> = {}) =>
  page(
    createElement(McpServerDetail, {
      entry,
      entries: [entry],
      sync: undefined as never,
      projects: [],
      chatApps: [],
      busy: null,
      error: null,
      told: async () => false,
      canAdminister: true,
      logins: [
        { provider: 'claude-code', accountId: 'work' },
        { provider: 'claude-code', accountId: 'home' },
      ],
      loginsOf,
      signingIn: false,
      accessModes: true,
      onChanged: () => {},
      onClose: () => {},
      onEdit: () => {},
      onSignIn: () => {},
      onSignInAccount: () => {},
      onCancelSignIn: () => {},
      onApply: () => {},
      onTurnOnWaiting: () => {},
      onStopSharing: () => {},
      onAct: () => {},
      onEnabled: () => {},
      onUse: () => {},
      onRemove: () => {},
      ...overrides,
    }),
  )

it('shows the chosen logins, and one that still has to be turned on', () => {
  const html = detail()
  expect(html).toMatch(/aria-pressed="true"[^>]*title="Studio login"|title="Studio login"[^>]*aria-pressed="true"/)
  expect(html).toContain('Not turned on yet for Home login')
  // An older host keeps no choice of logins, so none is shown.
  expect(detail({ loginsOf: undefined })).not.toContain('All logins')
})

it('explains the copy an agent loads itself, and asks for keys that were not copied', () => {
  const html = detail({ entry: { ...entry, needs: ['Authorization'] }, found: server({ connectionId: 'c' }) })
  expect(html).toContain('Also in the settings of Codex, and loaded from there')
  expect(html).toContain('Ramu did not copy these from the original file.')
  expect(html).toMatch(/type="password"/)
  expect(html).toContain('Sign in instead')
})

it('sets every tool at once by the access mode or always allowed, saying where they differ and what stays off', () => {
  const pressed = (html: string) =>
    ['Follow access mode', 'Always allow'].filter((label) =>
      new RegExp(`<button[^>]*aria-pressed="true"[^>]*>${label}<`).test(html),
    )
  expect(pressed(detail())).toEqual(['Follow access mode'])
  const tools = [
    { name: 'read', approval: 'connection' as const },
    { name: 'write', approval: 'always' as const },
  ]
  const granted = [{ provider: 'claude-code' as const, accountId: 'work', tools }]
  const mixed = detail({ entry: { ...entry, granted, off: ['remove'] } })
  expect(mixed).toContain('Mixed')
  expect(pressed(mixed)).toEqual([])
  expect(mixed).toContain('1 tool stays off.')
  // An older host asks in every mode, so it gets no choice that means something else there.
  expect(detail({ accessModes: false })).not.toContain('Follow access mode')
})

it('names the address a server moved to and offers to use it', () => {
  const moved = { kind: 'wrong-address' as const, movedTo: 'https://new.example/mcp' }
  const html = detail({ entry: { ...entry, status: 'failed', problem: moved } })
  expect(html).toContain('https://new.example/mcp')
  expect(html).toContain('Use this address')
})

it('says in the editor what is wrong with an address, before it is saved', () => {
  const editor = (url: string) =>
    page(
      createElement(ConnectionEditor, {
        initial: { ...entry.connection, transport: { type: 'http', url, headerSecretRefs: {} } },
        projects: [],
        hostName: 'this host',
        busy: false,
        onSave: () => {},
        onCancel: () => {},
        onSetCredential: () => {},
        onRemoveCredential: () => {},
      }),
    )
  expect(editor('http://localhost:3000/mcp')).toMatch(/role="alert"[^>]*>Ramu connects only to https:/)
  expect(editor('https://docs.example/mcp?key=x')).toMatch(/role="alert"[^>]*>Remove everything from the \? on/)
  expect(editor('https://docs.example/mcp')).not.toContain('role="alert"')
})
