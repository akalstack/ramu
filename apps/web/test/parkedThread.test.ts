import { createElement, type ReactNode } from 'react'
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
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', invoke: vi.fn() }),
  useHostConnection: () => ({ name: 'Studio' }),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ tasks: [{ id: 'api' }], openTask: vi.fn() }),
  useHostRuntime: () => ({ on: () => () => {} }),
}))
vi.mock('../src/composer/Composer', () => ({
  Composer: (props: { placeholder: string; attachBlocked?: string; onAttachmentsChange?: unknown }) =>
    createElement('textarea', {
      placeholder: props.placeholder,
      'data-attaches': props.onAttachmentsChange ? '' : undefined,
      'data-blocked': props.attachBlocked,
    }),
}))
vi.mock('../src/needs-you/ThreadStateStrip', () => ({
  UnstartedThreadStrip: ({ task }: { task: { id: string } }) => createElement('div', { 'data-strip': task.id }),
}))
vi.mock('../src/composer/Attachments', () => ({ Attachments: () => null }))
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
  UserMessage: ({ event, via }: { event: { text: string; attachments?: { name: string }[] }; via?: string }) =>
    createElement(
      'div',
      { 'data-bubble': via ?? '' },
      event.text,
      event.attachments?.map((file) => file.name),
    ),
}))
vi.mock('../src/views/agent/components/StartedThreads', () => ({
  ThreadMessageCard: ({ from, status }: { from: { title: string; detail?: string }; status?: ReactNode }) =>
    createElement('div', { 'data-incoming': from.title }, from.detail, status),
}))

vi.mock('@tanstack/react-query', () => ({ useQuery: vi.fn(), useQueryClient: () => ({}) }))

const { ParkedThreadView } = await import('../src/chat/ParkedThread')
const { UnstartedThread } = await import('../src/chat/UnstartedThread')
const { asksForHostStart } = await import('../src/workspace/hostStart')
const { useQuery } = await import('@tanstack/react-query')

const task = { id: 'web', title: 'Show the ETA', createdAt: 1 } as unknown as Task
const settings = { provider: 'claude-code', model: '' } as ParkedThread['settings']
const render = (parked: ParkedThread) => renderToStaticMarkup(createElement(ParkedThreadView, { task, parked }))

it('opens on the person’s first message as their bubble, saying it sends when it starts and waits for room', () => {
  const html = render({ prompt: 'Show the delivery ETA', settings, messages: [], waiting: { kind: 'room' } })
  expect(html).toContain('data-bubble=""')
  expect(html).toContain('Show the delivery ETA')
  expect(html).toContain('Sends when it starts')
  expect(html).toContain('waiting for room')
  expect(html).toContain('data-strip="web"')
  expect(html).not.toMatch(/brief/i)
})

it('draws a first message a chat wrote as an incoming message, waiting after its thread, with Cancel start', () => {
  const html = render({
    prompt: 'Show the delivery ETA',
    from: { kind: 'thread-message', title: 'A project in Ramu', detail: 'Show the delivery ETA' },
    settings,
    messages: [],
    waiting: { kind: 'thread', taskId: 'api', title: 'Add the ETA field' },
  })
  expect(html).toContain('data-incoming="A project in Ramu"')
  expect(html).not.toContain('data-bubble')
  expect(html).toContain('after')
  expect(html).toContain('Add the ETA field')
  expect(html).toContain('Cancel start')
  // An incoming message has no pencil of its own, so the line under it carries one.
  expect(html).toContain('aria-label="Change message"')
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

it('offers files in its message box and shows the ones waiting with each message', () => {
  const file = (name: string) => ({ id: name, name, size: 1, mimeType: 'text/plain', path: '' })
  const html = render({
    prompt: 'Show the delivery ETA',
    attachments: [file('spec.pdf')],
    takesFiles: true,
    settings,
    messages: [{ text: '', at: 2, attachments: [file('screen.png')] }],
    waiting: { kind: 'room' },
  })
  expect(html).toContain('spec.pdf')
  expect(html).toContain('screen.png')
  expect(html).toContain('data-attaches')
  expect(html).not.toContain('data-blocked')
})

it('says why a host that cannot keep files takes none', () => {
  const html = render({ prompt: 'Show the ETA', settings, messages: [], waiting: { kind: 'room' } })
  expect(html).toContain('data-blocked="Update Ramu on Studio to attach files to a waiting thread."')
})

/** The pane of a thread with no conversation, given the host's answer about its parked start (undefined: not yet). */
const pane = (parked: ParkedThread | null | undefined, loading: boolean, more: Partial<Task> = {}) => {
  vi.mocked(useQuery).mockReturnValue({ data: parked, isPending: parked === undefined, refetch: vi.fn() } as never)
  return renderToStaticMarkup(
    createElement(
      UnstartedThread,
      { taskId: 'web', task: { ...task, ...more }, loading, hostName: 'Studio', children: null },
      createElement('div', { 'data-empty-thread': '' }),
    ),
  )
}

it('shows a queued thread’s first message while its conversations are still being read, not a load', () => {
  const parked: ParkedThread = { prompt: 'Show the ETA', settings, messages: [], waiting: { kind: 'room' } }
  const html = pane(parked, true)
  expect(html).toContain('Show the ETA')
  expect(html).toContain('waiting for room')
  expect(html).not.toContain('Loading conversation')
})

it('says a thread loads until the host answers, and never offers an empty box to one whose agent waits', () => {
  expect(pane(undefined, true)).toContain('Loading conversation')
  // Null too: one that left the line is starting, and its start is on its way.
  for (const parked of [undefined, null])
    expect(pane(parked, false, { startSettings: settings })).toContain('Loading conversation')
  expect(pane(undefined, false)).toContain('data-empty-thread')
  expect(pane(null, false)).toContain('data-empty-thread')
})

it('asks whether the host is starting a new thread without waiting for its conversations to be read', () => {
  expect(asksForHostStart({ read: false, sessions: 0, opened: 0 })).toBe(true)
  expect(asksForHostStart({ read: true, sessions: 0, opened: 0 })).toBe(true)
  // An open or known conversation is past its start.
  expect(asksForHostStart({ read: false, sessions: 0, opened: 1 })).toBe(false)
  expect(asksForHostStart({ read: true, sessions: 1, opened: 0 })).toBe(false)
})
