// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ClaudeCodePlugins } from '@ramu/shared/claudeCodePlugins'
import type { PluginOrigin } from '@ramu/shared/pluginOrigin'
import type { PluginListing, PluginReview } from '@ramu/shared/plugins'

// Browse opens a plugin's permission screen at once and lets it be confirmed only once the permissions are on it.

const commit = 'c'.repeat(40)
const listing = (name: string): PluginListing => ({
  name,
  description: `Deploys with ${name}`,
  version: '1.2.0',
  author: 'Akalstack',
  homepage: null,
  category: 'deploy',
  keywords: [],
  trust: 'official',
  adds: { connectors: ['acme'], skills: 2 },
  refusal: null,
  installed: false,
  commit,
})
const permissions = { commands: ['vercel ls'], network: ['api.vercel.com'] }
const review = (id: string, name: string) =>
  ({
    id,
    name,
    description: `Deploys with ${name}`,
    version: '1.2.0',
    author: 'Akalstack',
    license: 'MIT',
    trust: 'official',
    source: { location: 'https://github.com/akalstack/ramu-plugins', commit, signedBy: 'Akalstack' },
    permissions: {
      connectors: [],
      skills: [],
      mcpServers: [],
      cli: [],
      deployTargets: [],
      routines: [],
      secrets: [],
      ...permissions,
    },
    update: null,
    extraConfirm: false,
    unused: [],
    scripts: [],
    useChoice: true,
  }) as unknown as PluginReview

const host = vi.hoisted(() => ({
  calls: [] as unknown[][],
  reads: [] as { name: string; answer: (value: unknown) => void; refuse: (reason: Error) => void }[],
  claude: null as unknown,
}))
const invoke = vi.hoisted(() => async (method: string, ...args: unknown[]) => {
  host.calls.push([method, ...args])
  if (method === 'plugins.listings') return [listing('acme'), listing('globex-cli')]
  if (method === 'claudePlugins.list') return host.claude
  if (method === 'plugins.review' || method === 'claudePlugins.review')
    return new Promise((answer, refuse) => host.reads.push({ name: args[0] as string, answer, refuse }))
  if (method === 'plugins.confirm') return new Promise(() => {})
  if (method === 'mcpConnectors.status') return { connections: [] }
  if (method === 'learning.get') return { skills: [] }
  return []
})
const on = vi.hoisted(() => () => () => {})
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ invoke }),
  useHostConnection: () => ({ offline: false, connecting: false, name: 'This host' }),
}))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on }) }))
vi.mock('../src/workspace/hostChanges', () => ({ onHostChanges: () => () => {} }))
vi.mock('../src/connectors/hostLogins', () => ({ useHostPreferences: () => ({ providerBinaries: {} }) }))
vi.mock('../src/connectors/loginNames', () => ({ useLoginNames: () => ({}) }))
vi.mock('../src/connectors/openToolSettings', () => ({}))
vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
  useLanguage: () => 'en',
  formatCount: String,
}))

const { BrowseSection } = await import('../src/plugins/BrowseSection')

const open = async () => {
  const page = render(createElement(BrowseSection, { plugin: null, onTaken: () => {}, onOpen: () => {} }))
  await screen.findByText('Acme')
  return page
}
const row = (name: string) => screen.getByText(name).closest('li')!
const installRow = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Install ${name}` }))
const dialogButton = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const count = (method: string) => host.calls.filter(([called]) => called === method).length

beforeEach(() => {
  host.calls = []
  host.reads = []
  host.claude = { available: false, accountId: 'default', installed: [], marketplaces: [] } satisfies ClaudeCodePlugins
})
afterEach(cleanup)

it('opens at once on what the list knows, with Install off until the permissions are shown', async () => {
  await open()
  installRow('acme')
  // Before the host has answered anything.
  const dialog = screen.getByRole('alertdialog')
  expect(dialog.textContent).toContain('Install Acme')
  expect(dialog.textContent).toContain('Deploys with acme')
  expect(dialog.textContent).toContain('Version 1.2.0 · Akalstack')
  expect(dialog.textContent).toContain('You can continue once its permissions are shown.')
  expect(dialogButton('Install').disabled).toBe(true)
  fireEvent.click(dialogButton('Install'))
  expect(count('plugins.confirm')).toBe(0)

  await act(async () => host.reads[0]!.answer(review('r1', 'acme')))
  expect(dialog.textContent).toContain('vercel ls')
  expect(dialog.textContent).toContain('All providers, all logins, all repositories')
  expect(dialog.textContent).toContain(commit.slice(0, 12))
  expect(dialog.textContent).not.toContain('You can continue once')
  const installBtn = dialogButton('Install for all providers')
  expect(installBtn.disabled).toBe(false)
  fireEvent.click(installBtn)
  expect(host.calls).toContainEqual([
    'plugins.confirm',
    'r1',
    { use: { providers: ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'], projects: { all: true } } },
  ])
})

it('says why a read failed and reads again from the screen, still without letting it be confirmed', async () => {
  await open()
  installRow('acme')
  await act(async () => host.reads[0]!.refuse(new Error('Could not reach GitHub')))
  expect(screen.getByRole('alert').textContent).toContain('Could not reach GitHub')
  expect(dialogButton('Install').disabled).toBe(true)
  fireEvent.click(dialogButton('Try again'))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(host.reads).toHaveLength(2)
  await act(async () => host.reads[1]!.answer(review('r2', 'acme')))
  expect(dialogButton('Install for all providers').disabled).toBe(false)
})

it('reads ahead where the pointer rests, not where it passes, and opens that review ready', async () => {
  await open()
  fireEvent.pointerEnter(row('Globex CLI'))
  fireEvent.pointerLeave(row('Globex CLI'))
  fireEvent.pointerEnter(row('Acme'))
  await waitFor(() => expect(host.reads).toHaveLength(1))
  expect(host.reads[0]!.name).toBe('acme')
  await act(async () => host.reads[0]!.answer(review('r1', 'acme')))
  installRow('acme')
  expect(dialogButton('Install for all providers').disabled).toBe(false)
  // Closed and opened again, the same commit is not read twice.
  fireEvent.click(dialogButton('Cancel'))
  installRow('acme')
  expect(dialogButton('Install for all providers').disabled).toBe(false)
  expect(host.reads).toHaveLength(1)
})

it('lets what it read go when Browse closes', async () => {
  const page = await open()
  installRow('acme')
  await act(async () => host.reads[0]!.answer(review('r1', 'acme')))
  page.unmount()
  expect(host.calls).toContainEqual(['plugins.cancel', 'r1'])
})

it('offers no marketplace to add, also from an older host, and lists Ramu’s own plugins once', async () => {
  const offer = (name: string, market: string) => ({
    id: `${name}@${market}`,
    name,
    description: '',
    category: null,
    installed: false,
    command: '',
  })
  host.claude = {
    available: true,
    accountId: 'default',
    installed: [],
    marketplaces: [
      { name: 'ramu-plugins', source: 'akalstack/ramu-plugins', plugins: [offer('acme', 'ramu-plugins')] },
      { name: 'other', source: 'someone/other', plugins: [offer('alpha', 'other')] },
    ],
    addRamu: { source: 'akalstack/ramu-plugins', command: 'claude plugin marketplace add akalstack/ramu-plugins' },
  }
  await open()
  await screen.findByText('Alpha')
  expect(screen.queryByText(/marketplace add/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Add marketplace' })).toBeNull()
  expect(screen.getAllByText('Acme')).toHaveLength(1)
})

it('opens Use on other providers at once too', async () => {
  host.claude = {
    available: true,
    accountId: 'default',
    installed: [
      {
        id: 'alpha@other',
        name: 'alpha',
        marketplace: 'other',
        version: '3',
        description: 'First',
        scope: 'user',
        enabled: true,
        parts: { skills: ['one'], commands: [], agents: [], mcp: [], claudeOnly: [] },
        mirror: null,
        unshareable: null,
      },
    ],
    marketplaces: [],
  } satisfies ClaudeCodePlugins
  await open()
  fireEvent.click(await screen.findByText('Alpha'))
  fireEvent.click(dialogButton('Use on other providers'))
  expect(screen.getByRole('alertdialog').textContent).toContain('Install Alpha')
  expect(dialogButton('Install').disabled).toBe(true)
  expect(host.reads.map((read) => read.name)).toEqual(['alpha@other'])
})

it('hides the who-gets-it picker when an older host sends no useChoice', async () => {
  await open()
  installRow('acme')
  const legacy = { ...review('r-old', 'acme'), useChoice: undefined }
  await act(async () => host.reads[0]!.answer(legacy))
  const dialog = screen.getByRole('alertdialog')
  expect(dialog.textContent).not.toContain('Who gets it')
  expect(dialogButton('Install').disabled).toBe(false)
})

it('starts focus on Cancel for community plugins and on Install for official plugins', async () => {
  await open()
  installRow('acme')
  await act(async () => host.reads[0]!.answer({ ...review('r-comm', 'acme'), extraConfirm: true, trust: 'community' }))
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Cancel'))
  fireEvent.click(dialogButton('Cancel'))
  installRow('globex-cli')
  await act(async () => host.reads[1]!.answer(review('r-off', 'globex-cli')))
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Install for all providers'))
})

it('never folds commands, secrets or scripts and keeps other kinds in folded rows with counts', async () => {
  await open()
  installRow('acme')
  await act(async () =>
    host.reads[0]!.answer({
      ...review('r-sec', 'acme'),
      permissions: {
        connectors: ['Vercel'],
        skills: ['deploy', 'logs'],
        mcpServers: [],
        network: ['api.vercel.com'],
        commands: ['vercel ls'],
        cli: [],
        secrets: ['Vercel token'],
        routines: [],
      },
      scripts: [{ skill: 'deploy', path: 'run.sh', text: 'echo hi' }],
    }),
  )
  const dialog = screen.getByRole('alertdialog')
  // Commands, secrets and scripts are directly visible without expanding.
  expect(dialog.textContent).toContain('vercel ls')
  expect(dialog.textContent).toContain('Vercel token')
  expect(dialog.textContent).toContain('echo hi')
  // Foldable kinds live inside closed <details> elements.
  const closed = [...dialog.querySelectorAll('details:not([open])')].map((el) => el.textContent)
  expect(closed.some((text) => text?.includes('Source'))).toBe(true)
  expect(closed.some((text) => text?.includes('Skills') && text?.includes('2'))).toBe(true)
})

it('says where each Claude Code plugin comes from, and asks again only where the host says so', async () => {
  const installed = (name: string, origin?: PluginOrigin) => ({
    id: `${name}@claude-plugins-official`,
    name,
    marketplace: 'claude-plugins-official',
    version: '',
    description: null,
    scope: 'user',
    enabled: true,
    parts: { skills: ['one'], commands: [], agents: [], mcp: [], claudeOnly: [] },
    mirror: null,
    unshareable: null,
    ...(origin ? { origin } : {}),
  })
  const elsewhere = { kind: 'marketplace', name: 'claude-plugins-official', source: 'someone/else' } as const
  host.claude = {
    available: true,
    accountId: 'default',
    installed: [
      installed('tracker', { kind: 'claude-official' }),
      installed('imitation', elsewhere),
      // An older host names no origin.
      installed('older'),
    ],
    marketplaces: [],
  } satisfies ClaudeCodePlugins
  await open()
  await screen.findByText('Tracker')
  expect(row('Tracker').textContent).toContain('Claude official')
  for (const name of ['Imitation', 'Older']) expect(row(name).textContent).toContain('From claude-plugins-official')
  expect(screen.queryByText('Community')).toBeNull()

  const shared = { version: '0.0.0', trust: 'community', claudeCode: { providers: ['codex'], claudeOnly: [] } } as const
  const share = (name: string) => {
    fireEvent.click(screen.getByText(name))
    fireEvent.click(dialogButton('Use on other providers'))
  }
  share('Tracker')
  await act(async () =>
    host.reads[0]!.answer({
      ...review('r1', 'tracker'),
      ...shared,
      origin: { kind: 'claude-official' },
      useChoice: undefined,
    }),
  )
  const dialog = screen.getByRole('alertdialog')
  expect(dialog.textContent).toContain('Listed in Anthropic’s official marketplace.')
  expect(dialog.textContent).not.toMatch(/Community|0\.0\.0/)
  fireEvent.click(dialogButton('Install'))
  expect(host.calls).toContainEqual(['plugins.confirm', 'r1', undefined])
})

it('asks a second question that names the marketplace', async () => {
  host.claude = {
    available: true,
    accountId: 'default',
    installed: [
      {
        id: 'tool@acme',
        name: 'tool',
        marketplace: 'acme',
        version: 'c9308d8f85c0',
        description: null,
        scope: 'user',
        enabled: true,
        parts: { skills: ['one'], commands: [], agents: [], mcp: [], claudeOnly: [] },
        mirror: null,
        unshareable: null,
        origin: { kind: 'marketplace', name: 'acme', source: 'acme/tools' },
      },
    ],
    marketplaces: [],
  } satisfies ClaudeCodePlugins
  await open()
  fireEvent.click(await screen.findByText('Tool'))
  expect(screen.getByRole('alertdialog').textContent).toContain('Commit c9308d8')
  fireEvent.click(dialogButton('Use on other providers'))
  await act(async () =>
    host.reads[0]!.answer({
      ...review('r1', 'tool'),
      trust: 'community',
      extraConfirm: true,
      claudeCode: { providers: ['codex'], claudeOnly: [] },
      origin: { kind: 'marketplace', name: 'acme', source: 'acme/tools' },
      useChoice: undefined,
    }),
  )
  fireEvent.click(dialogButton('Install'))
  expect(screen.getByRole('alertdialog').textContent).toContain('Use a plugin from acme?')
  expect(count('plugins.confirm')).toBe(0)
  fireEvent.click(dialogButton('Use anyway'))
  expect(host.calls).toContainEqual(['plugins.confirm', 'r1', { community: true }])
})
