import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_COMPUTER_NOTICES, savedComputerNotices } from '@ramu/shared/chat/computerNotices'
import { NOTICE_EVENT_TEXT, NOTICE_EVENTS } from '@ramu/shared/chat/noticeRouting'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'

const device = vi.hoisted(() => ({ value: null as string | null, grants: [] as object[] }))
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: { getItem: () => device.value, setItem: () => {}, subscribe: () => () => {} },
}))
vi.mock('../src/ipc', () => ({ ramu: { invoke: vi.fn() } }))
vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string>) => (values ? text.replace('{0}', values[0]!) : text),
  useLanguage() {},
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: queryKey[0] === 'artifact-grants' ? device.grants : undefined,
  }),
}))
vi.mock('../src/settings/SettingsScope', async () => ({
  SettingsScopeContext: (await import('react')).createContext(null),
  useSettingsInvoke: () => vi.fn(),
}))
vi.mock('../src/components/settings-row', () => ({
  SettingsGroupTitle: ({ children }: { children: string }) => `{${children}}`,
  SettingsRow: ({ children }: { children: unknown }) => children,
  SettingsLabel: ({ title }: { title: string }) => `<${title}>`,
}))
vi.mock('../src/Menu', () => ({ Dropdown: ({ label }: { label: string }) => `(${label})` }))
vi.mock('@/components/ui/switch', () => ({
  Switch: (props: Record<string, string>) => `(${props['aria-label']})`,
}))
import { showsToast } from '../src/chat/computerNotices'
import { NotificationSettings } from '../src/settings/NotificationSettings'

const markup = (platform: string) => {
  vi.stubGlobal('navigator', { platform })
  return renderToStaticMarkup(
    createElement(NotificationSettings, { draft: DEFAULT_APP_PREFERENCES, onChange: () => {}, busy: false }),
  )
}
const page = (platform: string) => {
  const html = markup(platform)
  return [...html.matchAll(/\{(.+?)\}|&lt;(.+?)&gt;/g)].map((match) => (match[1] ? `[${match[1]}]` : match[2]))
}
const EVENTS = NOTICE_EVENTS.map((event) => NOTICE_EVENT_TEXT[event].title).filter((title) => title !== 'Artifacts')
const DOCK = 'Bounce the Dock icon when Ramu needs you'

beforeEach(() => {
  device.value = savedComputerNotices(DEFAULT_COMPUTER_NOTICES)
  device.grants = []
})

it('lists each event once, then what belongs to this computer, the phone and both, with the Dock on a Mac only', () => {
  const rows = [
    ...['[What notifies you]', ...EVENTS],
    ...['[This computer]', 'Notification sound'],
    ...['[Phone and chat apps]', 'Reach me on'],
    ...['[Everywhere]', 'Quiet hours'],
  ]
  expect(page('Win32')).toEqual(rows)
  expect(page('MacIntel').filter((row) => row !== DOCK)).toEqual(rows)
  expect(page('MacIntel')).toContain(DOCK)
})

it('gives each event a control for this computer and one for the phone, and only the second in a browser page', () => {
  const both = ['(Failed work: this computer)', '(Failed work: phone and chat apps)']
  for (const control of both) expect(markup('MacIntel')).toContain(control)
  device.value = null
  expect(page('MacIntel').slice(0, 2)).toEqual(['[What notifies you]', 'Needs you'])
  expect(page('MacIntel')).not.toContain('[This computer]')
  for (const control of both) expect(markup('MacIntel')).not.toContain(control)
  expect(markup('MacIntel')).toContain('(Failed work)')
})

it('shows Artifacts once one may notify, or when its choice was changed', () => {
  expect(page('Win32')).not.toContain('Artifacts')
  device.grants = [{ grants: { notify: true } }]
  expect(page('Win32')).toContain('Artifacts')
  device.grants = []
  const { events } = DEFAULT_COMPUTER_NOTICES
  device.value = savedComputerNotices({ ...DEFAULT_COMPUTER_NOTICES, events: { ...events, artifacts: 'off' } })
  expect(page('Win32')).toContain('Artifacts')
})

it('shows a toast for an event unless it is off, or its banner shows instead', () => {
  const choose = (reviews: string) =>
    (device.value = savedComputerNotices({
      ...DEFAULT_COMPUTER_NOTICES,
      events: { ...DEFAULT_COMPUTER_NOTICES.events, reviews: reviews as never },
    }))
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
