import { createContext, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import type { ChannelInfo, ChannelsSummary, LearningSnapshot } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  summary: null as ChannelsSummary | null,
  servers: null as Partial<McpConnectorManagement> | null,
  learning: null as Partial<LearningSnapshot> | null,
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey.includes('mcpConnectors.status')
      ? state.servers
      : queryKey.includes('learning.get')
        ? state.learning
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

it('offers each chat app to link, with its own mark', () => {
  state.summary = { canAdminister: true, channels: [] } as unknown as ChannelsSummary
  const html = page()
  for (const name of ['Telegram', 'Discord', 'Slack', 'WhatsApp']) expect(html).toContain(name)
  expect(html).toContain('Link a chat app')
  expect(html).not.toContain('Linked chat apps')
})

it('shows only the code to scan for a WhatsApp number still waiting, and does not offer another', () => {
  state.summary = {
    canAdminister: true,
    channels: [channel({ kind: 'whatsapp', account: '', qr: 'code', state: 'connecting' })],
  } as unknown as ChannelsSummary
  const html = page()
  expect(html).toContain('WhatsApp link code')
  expect(html).not.toContain('Can ask')
  expect(html).not.toContain('A separate number, linked as a device')
  expect(html).toContain('A bot you make with @BotFather')
})

it('shows who may talk there once an app is linked', () => {
  state.summary = { canAdminister: true, channels: [channel({})] } as unknown as ChannelsSummary
  const html = page()
  expect(html).toContain('Linked chat apps')
  expect(html).toContain('Can ask')
})

it('lists the tools a chat app’s threads use and why, with Others can use this too once someone else may ask', () => {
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
  state.summary = {
    canAdminister: true,
    channels: [channel({ kind: 'whatsapp', owner: { id: 'me', name: 'Me' } })],
  } as unknown as ChannelsSummary
  const alone = page()
  expect(alone).toContain('Home Assistant')
  expect(alone).toContain('Only in WhatsApp')
  expect(alone).toContain('Available everywhere')
  expect(alone).toContain('Use an installed server or skill here too')
  // Nobody but the owner may ask yet, so there is no one to let in.
  expect(alone).not.toContain('Others can use this too')
  state.summary = {
    canAdminister: true,
    channels: [channel({ kind: 'whatsapp', owner: { id: 'me', name: 'Me' }, canAsk: [{ id: 'rina', name: 'Rina' }] })],
  } as unknown as ChannelsSummary
  const shared = page()
  expect(shared).toContain('Others can use this too')
  expect(shared).toContain('A server runs only for your own messages unless others can use it.')
})
