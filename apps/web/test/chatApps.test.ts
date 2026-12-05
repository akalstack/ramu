import { createContext, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { ChannelInfo, ChannelsSummary } from '@ramu/shared/types'

const state = vi.hoisted(() => ({ summary: null as ChannelsSummary | null }))
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: state.summary, error: null, refetch: () => {} }),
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
vi.mock('../src/Menu', () => ({ Dropdown: 'dropdown' }))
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
