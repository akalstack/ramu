import { createContext, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import { CAREFUL_HELP, type PersonServerChoice } from '@ramu/shared/personTools'
import type { VoiceNotesStatus } from '@ramu/shared/voiceNotes'
import type { ChannelInfo, ChannelPerson, ChannelsSummary, LearningSnapshot } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  summary: null as ChannelsSummary | null,
  servers: null as Partial<McpConnectorManagement> | null,
  choices: [] as PersonServerChoice[],
  learning: null as Partial<LearningSnapshot> | null,
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey.includes('mcpConnectors.status')
      ? state.servers
      : queryKey.includes('learning.get')
        ? state.learning
        : queryKey.includes('channel-person-servers')
          ? state.choices
          : state.summary,
    error: null,
    refetch: () => {},
  }),
  useQueryClient: () => ({ setQueryData: () => {} }),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? key),
}))
vi.mock('../src/settings/SettingsScope', () => ({
  SettingsScopeContext: createContext(null),
  useSettingsInvoke: () => async () => null,
  useSettingsEvents: () => () => () => {},
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'h', invoke: async () => null }) }))
vi.mock('../src/settings/usePairingOffer', () => ({ useQrImage: () => 'data:image/png;base64,' }))
vi.mock('../src/Menu', () => ({ Dropdown: 'dropdown', useContextMenu: () => ({ menu: null }) }))
vi.mock('../src/ipc', () => ({ copyText: async () => {}, invoke: async () => {} }))

const { ChannelsSection } = await import('../src/connectors/ChannelsSection')
const { ChannelSettings } = await import('../src/connectors/ChannelSettings')
const { RepositoryPicks } = await import('../src/connectors/RepositoryPicks')
const { PersonTools } = await import('../src/connectors/PersonTools')
const { ChannelSetup } = await import('../src/connectors/ChannelSetup')

const channel = (change: Partial<ChannelInfo>): ChannelInfo => ({
  id: 'c1',
  kind: 'telegram',
  account: '@ramu_bot',
  link: '',
  owner: null,
  linkCode: null,
  canAsk: [],
  groups: [],
  reactions: 'status',
  limitUsd: 2,
  spentUsd: 0,
  ignored: [],
  qr: null,
  state: 'connected',
  error: null,
  ...change,
})
const page = () => renderToStaticMarkup(createElement(ChannelsSection))

beforeEach(() => {
  state.summary = null
  state.servers = { connections: [] }
  state.learning = { skills: [] }
})

const owner = { id: 'me', name: 'Me' }
const linked = (change: Partial<ChannelInfo> = {}) => {
  state.summary = {
    canAdminister: true,
    channels: [channel({ owner, ...change })],
  } as unknown as ChannelsSummary
}
const settings = (change: Partial<ChannelInfo> = {}, canAdminister = true) =>
  renderToStaticMarkup(
    createElement(ChannelSettings, {
      channel: channel({ owner, ...change }),
      channels: [channel({ owner, ...change })],
      canAdminister,
      onChange: () => {},
      onRemoved: () => {},
      onLinkAnother: () => {},
    }),
  )
const setUp = (linkedAs: ChannelInfo | null, kind: ChannelInfo['kind'] = 'telegram') =>
  renderToStaticMarkup(createElement(ChannelSetup, { kind, channel: linkedAs, onLinked: () => {}, onFinish: () => {} }))

it('has one row for every chat app, with how it stands and one thing to do', () => {
  linked({ canAsk: [{ id: 'rina', name: 'Rina' }] })
  const html = page()
  for (const name of ['Telegram', 'Discord', 'Slack', 'WhatsApp']) expect(html).toContain(`<strong>${name}</strong>`)
  expect(html).toContain('Connected as @ramu_bot')
  expect(html).toContain('You can write to it, and people you allowed: 1.')
  expect(html).toContain('aria-label="Open: Telegram"')
  // One nobody linked says what it is; its button says it is not set up.
  expect(html).not.toContain('Not set up')
  expect(html).toContain('An app in your Slack workspace')
  expect(html).toContain('aria-label="Set up: Slack"')
})

it('says a refused token needs signing in, and why another app is not connected', () => {
  linked({ state: 'error', error: 'Telegram refused the bot token.', needsToken: true })
  expect(page()).toContain('Needs sign-in. Telegram refused the bot token.')
  expect(page()).toContain('aria-label="Sign in again: Telegram"')
  linked({ state: 'error', error: 'Telegram could not be reached.' })
  expect(page()).toContain('Not connected. Telegram could not be reached.')
  expect(page()).toContain('aria-label="Try again: Telegram"')
})

it('offers no set-up on a device that may not change the host’s connections', () => {
  state.summary = { canAdminister: false, channels: [channel({ owner })] } as unknown as ChannelsSummary
  const html = page()
  expect(html).toContain('aria-label="Open: Telegram"')
  expect(html).not.toContain('Set up')
  expect(settings({}, false)).not.toContain('Unlink')
})

it('sets an app up in steps that end in a test message', () => {
  const start = setUp(null)
  expect(start).toContain('Paste the token it gives you.')
  expect(start).not.toContain('Send a test message')
  const code = setUp(channel({ linkCode: '482913' }))
  expect(code).toContain('482913')
  expect(code).not.toContain('Paste the token here')
  const linkedNow = setUp(channel({ owner }))
  expect(linkedNow).not.toContain('482913')
  expect(linkedNow).toContain('Send a test message')
})

it('shows WhatsApp’s code to scan while its number is not linked', () => {
  expect(setUp(null, 'whatsapp')).toContain('Use a separate number, never your own.')
  const html = setUp(channel({ kind: 'whatsapp', account: '', qr: 'code', state: 'connecting' }), 'whatsapp')
  expect(html).toContain('alt="WhatsApp link code"')
  expect(html).not.toContain('Send a test message')
})

it('says who reaches the agent and with what rights, apart from who was not let in', () => {
  const html = settings({
    canAsk: [{ id: 'rina', name: 'Rina' }],
    groups: [{ id: 'g', name: 'Billing' }],
    ignored: [{ id: 'x', name: 'Stranger', kind: 'sender', count: 3, last: 1 }],
  })
  expect(html).toContain('You (Me)')
  expect(html).toContain('Everything you can do in Ramu.')
  expect(html).toContain('Answers and read-only work. Anything that would change something asks you first.')
  expect(html).toContain('Group Billing')
  expect(html).toContain('Stranger (not allowed)')
  expect(html).toContain('aria-label="Allow Stranger"')
})

it('lists the tools a chat app’s threads use and why', () => {
  const server = (
    id: string,
    name: string,
    scope: McpConnectorManagement['connections'][number]['connection']['scope'],
  ) =>
    ({
      connection: { id, name, enabled: true, scope },
      status: 'connected',
    }) as McpConnectorManagement['connections'][number]
  state.servers = {
    connections: [
      server('ha', 'Home Assistant', { hostWide: false, projectIds: [], channels: [{ id: 'c1', others: false }] }),
      server('search', 'Search', { hostWide: true, projectIds: [] }),
      server('linear', 'Linear', { hostWide: false, projectIds: ['p1'] }),
    ],
  }
  const alone = settings({ kind: 'whatsapp' })
  expect(alone).toContain('Home Assistant')
  expect(alone).toContain('Only in WhatsApp')
  expect(alone).toContain('Available everywhere')
  expect(alone).toContain('Use an installed server or skill here too')
  expect(settings({ kind: 'whatsapp', canAsk: [{ id: 'rina', name: 'Rina' }] })).toContain(
    'Choose what someone else can use in their entry in People.',
  )
})

it('shows the servers a person may use, says when one is off, and offers only those they do not have', () => {
  state.choices = [
    { id: 'house', name: 'House', tools: [{ name: 'light' }] },
    { id: 'music', name: 'Music', tools: [], off: true },
    { id: 'notes', name: 'Notes', tools: [] },
  ]
  const tools = (servers: ChannelPerson['servers']) =>
    renderToStaticMarkup(
      createElement(PersonTools, {
        person: { id: 'p', called: 'Dina', access: 'can-ask', accounts: [], servers } as unknown as ChannelPerson,
        busy: false,
        onChange: () => {},
      }),
    )
  const none = tools([])
  expect(none).toContain('Add an MCP server')
  expect(none).not.toContain('House')
  const asks = tools([{ id: 'house', use: 'ask', careful: true, tools: {} }])
  expect(asks).toContain('House')
  expect(asks).not.toContain(CAREFUL_HELP.slice(0, 40))
  // Only where a server works without asking is there something to be careful about.
  expect(tools([{ id: 'house', use: 'free', careful: true, tools: {} }])).toContain(CAREFUL_HELP.slice(0, 40))
  expect(tools([{ id: 'music', use: 'ask', careful: true, tools: {} }])).toContain('Off in Customize')
})

it('shows the repositories someone may read and offers the others', () => {
  const picks = (picked: string[]) =>
    renderToStaticMarkup(
      createElement(RepositoryPicks, {
        name: 'Dina',
        help: '',
        picked,
        choices: [{ id: 'shop', name: 'Shop' }],
        disabled: false,
        onChange: () => {},
      }),
    )
  expect(picks([])).toContain('Add a repository')
  expect(picks([])).not.toContain('Remove Shop')
  expect(picks(['shop'])).toContain('aria-label="Remove Shop"')
  // With every repository opened there is none left to add.
  expect(picks(['shop'])).not.toContain('Add a repository')
})

it('shows voice notes once for the host, off until turned on, with their size, progress and languages', () => {
  const notes = (change: Partial<VoiceNotesStatus>) => {
    state.summary = {
      canAdminister: true,
      channels: [],
      voiceNotes: { on: true, state: 'ready', total: 577_000_000, language: 'auto', ...change },
    } as unknown as ChannelsSummary
    return page()
  }
  const off = notes({ on: false, state: 'missing' })
  expect(off).toContain('Turning it on downloads 577 MB once.')
  expect(off).not.toContain('Language in voice notes')
  expect(notes({ state: 'downloading', received: 120_400_000 })).toContain('Downloading, 120 of 577 MB')
  expect(notes({ state: 'missing' })).toContain('>Download<')
  const failed = notes({ state: 'missing', error: 'The speech engine does not start on this host.' })
  expect(failed).toContain('The speech engine does not start on this host.')
  expect(failed).toContain('>Try again<')
  const ready = notes({})
  expect(ready).toContain('Uses 577 MB on this host.')
  expect(ready).toContain('Remove what voice notes downloaded')
  expect(ready).toContain('Language in voice notes')
  // A host from before voice notes sends none.
  linked()
  expect(page()).not.toContain('Voice notes')
})
