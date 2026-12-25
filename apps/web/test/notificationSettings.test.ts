import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_COMPUTER_NOTICES } from '@ramu/shared/chat/computerNotices'
import { NOTICE_EVENT_TEXT, NOTICE_EVENTS } from '@ramu/shared/chat/noticeRouting'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'

const device = vi.hoisted(() => ({ value: null as string | null }))
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: { getItem: () => device.value, setItem: () => {}, subscribe: () => () => {} },
}))
vi.mock('../src/ipc', () => ({ ramu: { invoke: vi.fn() } }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage() {} }))
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: undefined }) }))
vi.mock('../src/settings/SettingsScope', async () => ({
  SettingsScopeContext: (await import('react')).createContext(null),
  useSettingsInvoke: () => vi.fn(),
}))
vi.mock('../src/components/settings-row', () => ({
  SettingsGroupTitle: ({ children }: { children: string }) => `{${children}}`,
  SettingsRow: ({ children }: { children: unknown }) => children,
  SettingsLabel: ({ title }: { title: string }) => `<${title}>`,
}))
vi.mock('../src/Menu', () => ({ Dropdown: () => null }))
vi.mock('@/components/ui/switch', () => ({ Switch: () => null }))
import { showsToast } from '../src/chat/computerNotices'
import { NotificationSettings } from '../src/settings/NotificationSettings'

const page = (platform: string) => {
  vi.stubGlobal('navigator', { platform })
  const html = renderToStaticMarkup(
    createElement(NotificationSettings, { draft: DEFAULT_APP_PREFERENCES, onChange: () => {}, busy: false }),
  )
  return [...html.matchAll(/\{(.+?)\}|&lt;(.+?)&gt;/g)].map((match) => (match[1] ? `[${match[1]}]` : match[2]))
}
const EVENTS = NOTICE_EVENTS.map((event) => NOTICE_EVENT_TEXT[event].title)
const DOCK = 'Bounce the Dock icon when Ramu needs you'

beforeEach(() => {
  device.value = JSON.stringify(DEFAULT_COMPUTER_NOTICES)
})

it('groups the same events in the same order by where they arrive, with the Dock on a Mac only', () => {
  const rows = [
    ...['[This computer]', ...EVENTS, 'Notification sound'],
    ...['[Phone and chat apps]', 'Reach me on', ...EVENTS],
    ...['[Everywhere]', 'Quiet hours'],
  ]
  expect(page('Win32')).toEqual(rows)
  expect(page('MacIntel').filter((row) => row !== DOCK)).toEqual(rows)
  expect(page('MacIntel')).toContain(DOCK)
})

it('leaves this computer out where no desktop app keeps its choices', () => {
  device.value = null
  expect(page('MacIntel')[0]).toBe('[Phone and chat apps]')
})

it('shows a toast for an event unless it is off, or its banner shows instead', () => {
  const choose = (reviews: string) =>
    (device.value = JSON.stringify({ events: { ...DEFAULT_COMPUTER_NOTICES.events, reviews } }))
  const shown = (focused: boolean) => {
    vi.stubGlobal('document', { hasFocus: () => focused })
    return showsToast('reviews')
  }
  choose('app')
  expect([shown(true), shown(false)]).toEqual([true, true])
  choose('banner')
  expect([shown(true), shown(false)]).toEqual([true, false])
  choose('off')
  expect([shown(true), shown(false)]).toEqual([false, false])
})
