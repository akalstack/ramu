import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ParkedThread, Task } from '@ramu/shared/types'

vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn(), copyText: vi.fn() }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en',
  formatCount: (value: number) => String(value),
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ tasks: [{ id: 'api' }], openTask: vi.fn() }),
  useHostRuntime: () => ({ on: () => () => {} }),
}))
vi.mock('../src/composer/Composer', () => ({
  Composer: ({ placeholder }: { placeholder: string }) => createElement('textarea', { placeholder }),
}))
vi.mock('../src/chat/HostNotes', () => ({ HostNotes: () => createElement('div', { 'data-host-notes': '' }) }))
vi.mock('../src/chat/AgentControls', () => ({ AgentControls: () => null }))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: {} }) }))
vi.mock('../src/settings/Usage', () => ({ useUsage: () => [], useAccountUsage: () => [], windowLabel: () => '' }))
vi.mock('../src/sidebar/projects/threadUndo', () => ({ offerThreadUndo: vi.fn() }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: (...key: unknown[]) => key }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/chat/MarkdownText', () => ({
  MarkdownText: ({ children }: { children: string }) => createElement('p', null, children),
}))
vi.mock('../src/models/ModelSets', () => ({ useModelSets: () => ({ catalogs: [] }) }))
// The rows the transcript draws once sent: stand-ins that say which one drew the message.
vi.mock('../src/views/agent/components/UserMessage', () => ({
  UserMessage: ({ event, via }: { event: { text: string }; via?: string }) =>
    createElement('div', { 'data-bubble': via ?? '' }, event.text),
}))
vi.mock('../src/views/agent/components/StartedThreads', () => ({
  ThreadMessageCard: ({ from }: { from: { title: string; detail?: string } }) =>
    createElement('div', { 'data-incoming': from.title }, from.detail),
}))

vi.mock('@tanstack/react-query', () => ({ useQuery: vi.fn(), useQueryClient: () => ({}) }))

const { ParkedThreadView } = await import('../src/chat/ParkedThread')

const task = { id: 'web', title: 'Show the ETA', createdAt: 1 } as unknown as Task
const settings = { provider: 'claude-code', model: '' } as ParkedThread['settings']
const render = (parked: ParkedThread) => renderToStaticMarkup(createElement(ParkedThreadView, { task, parked }))

it('opens on the person’s first message as their bubble, saying it sends when it starts and waits for room', () => {
  const html = render({ prompt: 'Show the delivery ETA', settings, messages: [], waiting: { kind: 'room' } })
  expect(html).toContain('data-bubble=""')
  expect(html).toContain('Show the delivery ETA')
  expect(html).toContain('Sends when it starts')
  expect(html).toContain('waiting for room')
  expect(html).toContain('data-host-notes')
  expect(html).not.toMatch(/brief/i)
})

it('draws a first message a chat wrote as an incoming message, waiting after its thread, with Cancel start', () => {
  const html = render({
    prompt: 'Show the delivery ETA',
    from: { kind: 'thread-message', title: 'Ramu’s chat', detail: 'Show the delivery ETA' },
    settings,
    messages: [],
    waiting: { kind: 'thread', taskId: 'api', title: 'Add the ETA field' },
  })
  expect(html).toContain('data-incoming="Ramu’s chat"')
  expect(html).not.toContain('data-bubble')
  expect(html).toContain('after')
  expect(html).toContain('Add the ETA field')
  expect(html).toContain('Cancel start')
  // An incoming message has no pencil of its own, so the line under it carries one.
  expect(html).toContain('aria-label="Change message"')
  expect(html).not.toContain('data-host-notes')
})

it('shows each queued message by who sent it, marked queued with a way to drop it', () => {
  const html = render({
    prompt: 'Show the delivery ETA',
    settings,
    messages: [
      { text: 'Use the API’s field', at: 2 },
      { text: 'Rebased on main', at: 3, from: 'Add the ETA field' },
    ],
    waiting: { kind: 'room' },
  })
  expect(html).toContain('Use the API’s field')
  expect(html).toContain('data-incoming="Add the ETA field"')
  expect(html.match(/Queued · sent after the first message/g)).toHaveLength(2)
  expect(html).toContain('aria-label="Drop this waiting message"')
  expect(html).toContain('placeholder="Message this thread. It reads it after the first message when it starts."')
})
