import { afterEach, expect, it, vi } from 'vitest'
import { testFolders } from './fixtures/artifactFolders'
import { openDb, type Db } from '../src/db'
import { InteractiveStore, type InteractiveInput } from '../src/interactive/store'
import { PageStore } from '../src/interactive/pages'
import { PageAi } from '../src/interactive/pageAi'
import { gmailQuery } from '../src/interactive/pageMail'
import { pageCapabilitiesOf } from '../src/interactive/capabilities'
import { NeedsYouNotices } from '../src/background/notices'
import { DEFAULT_AGENT_SETTINGS } from '@ramu/shared/types'
import type { SuitePart } from '../src/connectors/suites/suite'
import type { ArtifactInfo } from '@ramu/shared/artifacts'

const databases: Db[] = []
afterEach(() => {
  for (const db of databases.splice(0)) db.close()
})
const html = (capabilities: unknown) =>
  `<meta name="ramu-capabilities" content='${JSON.stringify(capabilities)}'><p>Inbox</p>`
const previewer = async () => ({
  screenshot: 'data:image/png;base64,AA==',
  wideScreenshot: 'data:image/png;base64,AQ==',
  height: 400,
  checks: [],
  errors: [] as string[],
})

async function setup(capabilities: unknown = {}) {
  const db = openDb(':memory:')
  databases.push(db)
  db.exec(
    "INSERT INTO projects(id,name,created_at) VALUES('p','P',0); INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES('t','p','T','current','idle',0); INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES('s','t','codex','/tmp','idle',0)",
  )
  const interactive = new InteractiveStore(db, testFolders(), vi.fn(), previewer)
  const pages = new PageStore(db, interactive, vi.fn())
  const input: InteractiveInput = { title: 'Inbox', summary: 'Mail', html: html(capabilities), checks: [] }
  const keep = async (title: string) => {
    const v = interactive.publish('s', (await interactive.preview('s', input)).id, title)
    return await pages.keep('s', v.id, { title, icon: '📬' })
  }
  return { pages, keep }
}

/** A part whose tools answer from a fixed list, recording what they were asked. */
function part(server: string, tools: Record<string, (input: Record<string, unknown>) => unknown>): SuitePart {
  return {
    server,
    label: server,
    address: `https://example.com/${server}`,
    tools: Object.entries(tools).map(([name, run]) => ({
      name,
      title: name,
      description: name,
      input: {},
      readOnly: true,
      destructive: false,
      untrusted: true,
      run: vi.fn(async (input: unknown) => run(input as Record<string, unknown>)),
    })),
  }
}

function handlers(pages: PageStore, parts: { source: string; part: SuitePart }[], more: object = {}) {
  return import('../src/ipc/handlers/artifacts').then(({ registerArtifactHandlers }) =>
    registerArtifactHandlers({
      pages,
      pageAi: new PageAi(
        pages,
        async () => ({ message: '', provider: 'codex', model: 'm' }),
        () => DEFAULT_AGENT_SETTINGS,
      ),
      connectors: {
        list: () => [
          { id: 'g1', credentials: [{ account: 'ana@example.com' }] },
          { id: 'm1', credentials: [{ account: 'ana@work.example.com' }] },
        ],
        suiteParts: async () => parts.map((entry) => ({ ...entry, api: {} })),
      },
      activity: { run: (_l: string, _d: string, work: () => unknown) => work() },
      ...more,
    } as never),
  )
}

const gmail = part('gmail', {
  gmail_search: () => ({
    messages: [
      {
        id: 'a',
        threadId: 'ta',
        from: 'Dewi',
        subject: 'Contract',
        date: '2026-12-06T10:00:00Z',
        snippet: 'Look',
        unread: true,
      },
      { id: 'b', threadId: 'tb', from: 'Budi', subject: 'Budget', date: '2026-12-04T10:00:00Z', snippet: 'Fine' },
    ],
  }),
  gmail_read: (input) => ({
    id: input.id,
    from: 'Dewi',
    to: 'ana@example.com',
    subject: 'Contract',
    date: '2026-12-06T10:00:00Z',
    body: 'Section 4, please.',
  }),
})
const outlook = part('outlook', {
  outlook_search: () => ({
    messages: [
      {
        id: 'c',
        conversationId: 'tc',
        from: 'Ops',
        subject: 'Uptime',
        date: '2026-12-05T10:00:00Z',
        preview: 'All up',
      },
    ],
  }),
})
const calendar = part('google-calendar', {
  calendar_list_events: () => [
    { id: 'e2', title: 'Review', start: '2026-12-07T13:00:00Z', end: '2026-12-07T14:00:00Z', attendees: [{}, {}] },
    { id: 'e1', title: 'Standup', start: '2026-12-07T09:00:00Z', end: '2026-12-07T09:15:00Z', attendees: [] },
  ],
})
const parts = [
  { source: 'g1:gmail', part: gmail },
  { source: 'm1:outlook', part: outlook },
  { source: 'g1:google-calendar', part: calendar },
]

it('validates mail, calendar and summary declarations', () => {
  expect(
    pageCapabilitiesOf({ html: html({ mail: { purpose: 'Mail waiting on me' }, summary: { stats: ['Unread'] } }) }),
  ).toEqual({ mail: { purpose: 'Mail waiting on me' }, summary: { stats: ['Unread'] } })
  expect(() => pageCapabilitiesOf({ html: html({ mail: { purpose: 'Send', send: true } }) })).toThrow('mail')
  expect(() => pageCapabilitiesOf({ html: html({ summary: { stats: [] } }) })).toThrow('summary')
})

it('reads mail headers only from accounts the person allowed, newest first and capped', async () => {
  const { pages, keep } = await setup({ mail: { purpose: 'Mail waiting on me' } })
  const page = await keep('Inbox')
  expect(page.pendingGrants).toEqual(['mail'])
  const methods = await handlers(pages, parts)
  const call = (method: string, args: unknown[]) => methods['artifacts.call']!.run(page.id, method, args)
  await expect(call('mail.list', [{}])).rejects.toThrow('not allowed to read your mail')
  expect(await methods['artifacts.accounts']!.run()).toEqual([
    { id: 'g1', label: 'ana@example.com', service: 'gmail', mail: true, calendar: true },
    { id: 'm1', label: 'ana@work.example.com', service: 'outlook', mail: true, calendar: false },
  ])
  pages.grant(page.id, { mail: ['g1', 'm1'] })
  const found = (await call('mail.list', [{ max: 2 }])) as { id: string; account: string }[]
  expect(found.map((message) => [message.id, message.account])).toEqual([
    ['a', 'g1'],
    ['c', 'm1'],
  ])
  expect(found[0]).not.toHaveProperty('body')
  // One account at a time, and the full text only of the message asked for.
  await expect(call('mail.read', [{ id: 'a', account: 'g1' }])).resolves.toMatchObject({ body: 'Section 4, please.' })
  pages.grant(page.id, { mail: ['m1'] })
  await expect(call('mail.read', [{ id: 'a', account: 'g1' }])).rejects.toThrow('not allowed to read that account')
  // Revoked, nothing is read.
  pages.grant(page.id, { mail: false })
  await expect(call('mail.list', [{}])).rejects.toThrow('not allowed')
  // Calendar was never declared, so it stays out of reach whatever the grants say.
  await expect(call('calendar.events', [{ from: '2026-12-07', to: '2026-12-08' }])).rejects.toThrow(
    'did not declare calendar',
  )
})

it('reads calendar events in a range, in order, and never through a share link', async () => {
  const { pages, keep } = await setup({ calendar: { purpose: 'My day' } })
  const page = await keep('Day')
  pages.grant(page.id, { calendar: ['g1'] })
  const methods = await handlers(pages, parts)
  const events = (await methods['artifacts.call']!.run(page.id, 'calendar.events', [
    { from: '2026-12-07', to: '2026-12-08' },
  ])) as { id: string; attendees: number }[]
  expect(events.map((event) => [event.id, event.attendees])).toEqual([
    ['e1', 0],
    ['e2', 2],
  ])
  const share = pages.share(page.id, false)
  expect(() =>
    methods['artifacts.shareCall']!.run(share.token, 'calendar.events', [{ from: '2026-12-07', to: '2026-12-08' }]),
  ).toThrow('does not allow')
})

it('turns a page’s mail filters into a Gmail search', () => {
  expect(
    gmailQuery({
      query: 'from:dewi',
      label: 'Clients 2026',
      unread: true,
      from: '2026-12-01T00:00:00Z',
      to: '2026-12-08T00:00:00Z',
    }),
  ).toBe('from:dewi label:Clients-2026 is:unread after:1796083200 before:1796688000')
  expect(gmailQuery({})).toBe('')
})

it('pins at most six in the person’s order, keeps their card summaries and raises one Needs you row', async () => {
  const { pages, keep } = await setup({ notify: { purpose: 'Budget passed' }, summary: { stats: ['Spent', 'Left'] } })
  const kept: ArtifactInfo[] = []
  for (const title of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) kept.push(await keep(title))
  for (const page of kept.slice(0, 6)) pages.update(page.id, { pinned: true })
  expect(() => pages.update(kept[6]!.id, { pinned: true })).toThrow('At most 6')
  // The newest pin comes first; the person's order then holds.
  expect(pages.pinned().map((page) => page.title)).toEqual(['f', 'e', 'd', 'c', 'b', 'a'])
  pages.reorderPinned([kept[0]!.id, kept[1]!.id])
  expect(pages.pinned().map((page) => page.title)).toEqual(['a', 'b', 'f', 'e', 'd', 'c'])
  expect(pages.page({ pinned: true }, null, 50).items).toHaveLength(6)
  // Only the tiles the summary names, in its order.
  pages.saveSummary(kept[0]!.id, [
    { label: 'Left', value: '$40' },
    { label: 'Transactions', value: '12' },
    { label: 'Spent', value: '$960', tone: 'warning' },
  ])
  expect(pages.get(kept[0]!.id).summary?.stats).toEqual([
    { label: 'Spent', value: '$960', tone: 'warning' },
    { label: 'Left', value: '$40' },
  ])
  // An unpinned page keeps no summary.
  pages.saveSummary(kept[6]!.id, [{ label: 'Spent', value: '$1' }])
  expect(pages.get(kept[6]!.id).summary).toBeUndefined()
  pages.update(kept[0]!.id, { pinned: false })
  expect(pages.get(kept[0]!.id)).toMatchObject({ pinned: false })
  expect(pages.get(kept[0]!.id).summary).toBeUndefined()

  const notices = new NeedsYouNotices(vi.fn(), () => '')
  const methods = await handlers(pages, [], { notices, notifyPage: vi.fn() })
  pages.grant(kept[1]!.id, { notify: true })
  pages.grant(kept[6]!.id, { notify: true })
  methods['artifacts.call']!.run(kept[1]!.id, 'notify', ['Budget passed', 'Food is over by $40'])
  methods['artifacts.call']!.run(kept[1]!.id, 'notify', ['Budget passed', 'Food is over by $60'])
  // Not pinned: its notification reaches the phone but adds nothing to Needs you.
  methods['artifacts.call']!.run(kept[6]!.id, 'notify', ['Hello', 'There'])
  expect(notices.list()).toEqual([
    expect.objectContaining({ id: `artifact:${kept[1]!.id}`, kind: 'artifact', body: 'Food is over by $60' }),
  ])
  methods['artifacts.dismissNotice']!.run(kept[1]!.id)
  expect(notices.list()).toEqual([])
})
