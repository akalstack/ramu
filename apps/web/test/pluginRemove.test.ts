// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ClaudeCodeInstalledPlugin, ClaudeCodePlugins } from '@ramu/shared/claudeCodePlugins'
import type { InstalledPlugin, PluginListing } from '@ramu/shared/plugins'

// Every installed plugin can be removed from its details and its row's menu, with what goes named first.

const plugin = (id: string, name: string, claudeCodeId: string | null = null): InstalledPlugin => ({
  id,
  name,
  description: `About ${name}`,
  version: '1.0.0',
  author: null,
  trust: 'official',
  enabled: true,
  disabledProjects: [],
  autoUpdate: false,
  source: { location: 'index', commit: null, signedBy: null },
  claudeCodeId,
  installedAt: 1,
  updatedAt: 1,
  permissions: {} as InstalledPlugin['permissions'],
  parts: {
    connectors: claudeCodeId
      ? []
      : [{ id: 'c', name, label: 'Acme cloud', skills: ['acme-deploy'], servers: ['acme'] }],
    skills: [{ id: `${id}-skill`, name: `${name}-logs` }],
    mcp: [],
    routines: [],
    cli: null,
  },
  update: null,
})
const claudePlugin = (removal: ClaudeCodeInstalledPlugin['removal'], mirrorId?: string): ClaudeCodeInstalledPlugin => ({
  id: 'alpha@other',
  name: 'alpha',
  marketplace: 'other',
  version: '3',
  description: 'First',
  scope: 'user',
  enabled: true,
  parts: { skills: ['one'], commands: [], agents: [], mcp: [], claudeOnly: ['Hooks'] },
  mirror: mirrorId ? { id: mirrorId, enabled: true, stale: false, providers: ['codex'], skills: 1, mcp: 0 } : null,
  unshareable: null,
  ...(removal ? { removal } : {}),
})
const command = 'claude plugin uninstall alpha@other'

const host = vi.hoisted(() => ({
  calls: [] as unknown[][],
  installed: [] as unknown[],
  listed: ['acme'],
  claude: null as unknown,
  /** The lists do not answer any more, as on a slow link. */
  slow: false,
  removals: [] as { answer: () => void; refuse: (reason: Error) => void }[],
}))
const invoke = vi.hoisted(() => async (method: string, ...args: unknown[]) => {
  host.calls.push([method, ...args])
  if (host.slow && /list|installed/.test(method)) return new Promise(() => {})
  if (method === 'plugins.listings')
    return host.listed.map(
      (name) =>
        ({
          name,
          description: `About ${name}`,
          version: '1.0.0',
          author: null,
          homepage: null,
          category: 'deploy',
          keywords: [],
          trust: 'official',
          adds: {},
          refusal: null,
          installed: (host.installed as { name: string }[]).some((entry) => entry.name === name),
        }) as unknown as PluginListing,
    )
  if (method === 'plugins.installed') return host.installed
  if (method === 'claudePlugins.list') return host.claude
  if (method === 'plugins.uninstall' || method === 'claudePlugins.remove')
    return new Promise<void>((answer, refuse) => host.removals.push({ answer, refuse }))
  if (method === 'mcpConnectors.status') return { connections: [] }
  if (method === 'learning.get') return { skills: [] }
  return []
})
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ invoke }),
  useHostConnection: () => ({ offline: false, connecting: false, name: 'This host' }),
}))
const on = vi.hoisted(() => () => () => {})
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on }) }))
vi.mock('../src/workspace/hostChanges', () => ({ onHostChanges: () => () => {} }))
vi.mock('../src/connectors/openToolSettings', () => ({}))
vi.mock('../src/connectors/hostLogins', () => ({ useHostPreferences: () => ({ providerBinaries: {} }) }))
vi.mock('../src/connectors/loginNames', () => ({ useLoginNames: () => ({}) }))
vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
  useLanguage: () => 'en',
}))

const { BrowseSection } = await import('../src/plugins/BrowseSection')
const open = () => render(createElement(BrowseSection, { plugin: null, onTaken: () => {}, onOpen: () => {} }))
const list = (name: string) => screen.findByRole('list', { name })
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const dialog = () => screen.getByRole('alertdialog')
const claudeState = (installed: ClaudeCodeInstalledPlugin[]): ClaudeCodePlugins => ({
  available: true,
  accountId: 'default',
  installed,
  marketplaces: [],
})
/** Opens Remove from the first menu under this name. */
const removeFromMenu = async (name: string, how: 'button' | 'right-click' = 'button') => {
  const more = (await screen.findAllByRole('button', { name: `Actions for ${name}` }))[0]!
  if (how === 'button') fireEvent.click(more)
  else fireEvent.contextMenu(more.closest('li')!)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }))
  await waitFor(() => expect(dialog().textContent).toContain(name))
}

beforeEach(() => {
  host.calls = []
  host.removals = []
  host.slow = false
  host.installed = []
  host.listed = ['acme']
  host.claude = { ...claudeState([]), available: false }
})
afterEach(cleanup)

it('names what goes, says why it failed, finishes on Try again, and offers Install at once', async () => {
  host.installed = [plugin('p1', 'acme')]
  open()
  fireEvent.click((await list('Installed plugins')).querySelector('button')!)
  fireEvent.click(button('Remove'))
  for (const text of ['Remove Acme?', 'Acme cloud', 'acme-deploy, acme-logs', 'The keys and sign-ins saved for it'])
    expect(dialog().textContent).toContain(text)
  expect(dialog().textContent).not.toContain('claude plugin')
  fireEvent.click(button('Remove'))
  expect(button('Removing…').disabled).toBe(true)
  await act(async () => host.removals[0]!.refuse(new Error('Credentials are locked')))
  expect(screen.getByRole('alert').textContent).toContain('Credentials are locked')
  fireEvent.click(button('Try again'))
  // The row does not wait for the lists to be read again.
  host.slow = true
  host.removals[1]!.answer()
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(button('Install acme')).toBeTruthy()
  expect(host.calls.filter(([method]) => method === 'plugins.uninstall')).toEqual([
    ['plugins.uninstall', 'p1'],
    ['plugins.uninstall', 'p1'],
  ])
})

it.each(['button', 'right-click'] as const)('removes a Claude Code plugin from its row’s menu (%s)', async (how) => {
  host.installed = [plugin('m1', 'alpha', 'alpha@other')]
  host.claude = claudeState([claudePlugin({ command, projects: [], managed: false }, 'm1')])
  open()
  await removeFromMenu('Alpha', how)
  for (const text of ['From Claude Code', 'one', 'Hooks', 'From other providers', 'alpha-logs', command])
    expect(dialog().textContent).toContain(text)
  fireEvent.click(button('Remove'))
  expect(host.calls).toContainEqual(['claudePlugins.remove', 'alpha@other'])
  host.removals[0]!.answer()
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
})

it('says when a project or an organisation keeps a plugin, and offers no removal that cannot work', async () => {
  const project = { path: '/work/site', command: `${command} --scope project` }
  host.claude = claudeState([claudePlugin({ command: null, projects: [project], managed: true })])
  open()
  fireEvent.click((await list('Claude Code')).querySelector('button')!)
  fireEvent.click(button('Remove'))
  for (const text of ['Alpha cannot be removed here', 'Your organisation added it', project.path, project.command])
    expect(dialog().textContent).toContain(text)
  expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
  fireEvent.click(button('Done'))
  expect(host.removals).toEqual([])
})

it('offers no Remove for Claude Code’s plugins on a host from before it could', async () => {
  host.claude = claudeState([claudePlugin(undefined)])
  open()
  fireEvent.click((await list('Claude Code')).querySelector('button')!)
  expect(dialog().textContent).toContain('Where it works')
  expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
})

it('still lists a plugin whose catalogue entry or Claude Code original is gone', async () => {
  host.installed = [plugin('p2', 'globex'), plugin('m1', 'alpha', 'alpha@other')]
  open()
  const mine = await list('Installed plugins')
  await waitFor(() => expect(mine.textContent).toContain('Alpha'))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'globex' } })
  expect((await list('Installed plugins')).textContent).toContain('Globex')
  expect(screen.queryByText('Alpha')).toBeNull()
  await removeFromMenu('Globex')
  fireEvent.click(button('Remove'))
  expect(host.calls).toContainEqual(['plugins.uninstall', 'p2'])
})

it('removes what Claude Code has under a name only Ramu’s own entry shows', async () => {
  const own = { ...claudePlugin({ command, projects: [], managed: false }), name: 'acme', marketplace: 'ramu-plugins' }
  host.claude = {
    ...claudeState([own]),
    marketplaces: [{ name: 'ramu-plugins', source: 'akalstack/ramu-plugins', plugins: [] }],
  }
  open()
  await removeFromMenu('Acme')
  fireEvent.click(button('Remove'))
  expect(host.calls).toContainEqual(['claudePlugins.remove', 'alpha@other'])
})
