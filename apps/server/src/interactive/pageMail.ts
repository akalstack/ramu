// Mail and calendar as page data: what a page's code reads from the person's Google and Microsoft accounts through the
// connector suites' own read tools, on the accounts the person granted that page. Nothing here sends, changes or keeps
// anything: answers go to the open page and nowhere else.
import type { z } from 'zod'
import {
  PAGE_MAIL_MAX,
  type pageCalendarQuery,
  type pageMailQuery,
  type pageMailRead,
} from '@ramu/shared/artifactSource'
import type { ArtifactAccount, ArtifactInfo } from '@ramu/shared/artifacts'
import { cut, list, record, string, type SuiteApi, type SuitePart } from '../connectors/suites/suite'
import { CALENDAR_SERVERS, MAIL_SERVERS } from '../connectors/suites/watch'

/** One part of a signed-in suite, as `ConnectorService.suiteParts` lists it, with the account it reads. */
export interface PageAccountPart {
  /** The connector's id: what a grant names. */
  id: string
  account: string
  part: SuitePart
  api: SuiteApi
}

export interface PageMessage {
  account: string
  id: string
  thread: string
  from: string
  subject: string
  date: string
  snippet: string
  unread: boolean
}

export interface PageEvent {
  account: string
  id: string
  title: string
  start: string
  end: string
  allDay: boolean
  location: string
  organizer: string
  attendees: number
  meeting: string
  link: string
}

/** Longest message text a page gets: enough to read, not a whole archive in one call. */
const BODY_MAX = 20_000

function tool(part: SuitePart, name: string) {
  const found = part.tools.find((entry) => entry.name === name)
  if (!found) throw new Error(`${part.label} has no ${name} tool.`)
  return found
}

/** The accounts a page could be granted: every signed-in Google or Microsoft connector with mail or calendar on. */
export function pageAccounts(parts: PageAccountPart[]): ArtifactAccount[] {
  const byId = new Map<string, ArtifactAccount>()
  for (const { id, account, part } of parts) {
    const entry = byId.get(id) ?? { id, label: account, service: part.label, mail: false, calendar: false }
    if (MAIL_SERVERS.includes(part.server)) entry.mail = true
    if (CALENDAR_SERVERS.includes(part.server)) entry.calendar = true
    byId.set(id, entry)
  }
  return [...byId.values()]
}

/**
 * The parts a call may read: of the kind asked, on accounts the page declared and the person granted, and the one
 * account named when it names one.
 */
export function grantedParts(
  page: Pick<ArtifactInfo, 'capabilities' | 'grants'>,
  kind: 'mail' | 'calendar',
  parts: PageAccountPart[],
  account?: string,
): PageAccountPart[] {
  if (!page.capabilities[kind]) throw new Error(`This artifact did not declare ${kind}.`)
  const granted = page.grants[kind]
  if (!granted || !granted.length)
    throw new Error(`This artifact is not allowed to read your ${kind}. Allow it in Artifact settings.`)
  if (account && !granted.includes(account))
    throw new Error(`This artifact is not allowed to read that account's ${kind}. Allow it in Artifact settings.`)
  const servers = kind === 'mail' ? MAIL_SERVERS : CALENDAR_SERVERS
  const found = parts.filter(
    (entry) => servers.includes(entry.part.server) && granted.includes(entry.id) && (!account || entry.id === account),
  )
  if (!found.length)
    throw new Error(
      `No allowed account has its ${kind} on. Sign in or turn it on in Settings → Work and tools → Connectors.`,
    )
  return found
}

/** Gmail's search for a page's filters: its words, a label, and a date range in whole seconds. */
export function gmailQuery(spec: z.infer<typeof pageMailQuery>): string {
  const seconds = (value: string) => Math.floor(Date.parse(value) / 1000)
  return [
    spec.query?.trim() ?? '',
    // Gmail names a label with spaces by putting hyphens in their place.
    spec.label?.trim() ? `label:${spec.label.trim().replace(/\s+/g, '-')}` : '',
    spec.folder?.trim() ? `in:${spec.folder.trim().replace(/\s+/g, '-')}` : '',
    spec.unread ? 'is:unread' : '',
    spec.from ? `after:${seconds(spec.from)}` : '',
    spec.to ? `before:${seconds(spec.to)}` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

async function searchOne(entry: PageAccountPart, spec: z.infer<typeof pageMailQuery>, max: number) {
  const gmail = entry.part.server === 'gmail'
  const answer = record(
    gmail
      ? await tool(entry.part, 'gmail_search').run({ query: gmailQuery(spec) || 'in:inbox', max }, entry.api)
      : await tool(entry.part, 'outlook_search').run(
          {
            ...(spec.query?.trim() ? { query: spec.query } : {}),
            ...(spec.folder?.trim() || spec.label?.trim() ? { folder: spec.folder?.trim() || spec.label?.trim() } : {}),
            ...(spec.from ? { since: spec.from } : {}),
            ...(spec.to ? { before: spec.to } : {}),
            unread: !!spec.unread,
            max,
          },
          entry.api,
        ),
  )
  return list(answer.messages).map((message): PageMessage => ({
    account: entry.id,
    id: string(message.id),
    thread: string(gmail ? message.threadId : message.conversationId),
    from: string(message.from),
    subject: string(message.subject),
    date: new Date(Date.parse(string(message.date)) || 0).toISOString(),
    snippet: cut(string(gmail ? message.snippet : message.preview), 300),
    unread: message.unread === true,
  }))
}

/** Headers and snippets from every granted mailbox (or the one named), newest first, at most `max` in all. */
export async function pageMail(parts: PageAccountPart[], spec: z.infer<typeof pageMailQuery>): Promise<PageMessage[]> {
  const max = spec.max ?? 20
  const found = await Promise.all(parts.map((entry) => searchOne(entry, spec, Math.min(PAGE_MAIL_MAX, max))))
  return found
    .flat()
    .filter((message) => message.id)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, max)
}

/** One message's text, for a page that shows it when the person opens it. */
export async function pageMailMessage(parts: PageAccountPart[], spec: z.infer<typeof pageMailRead>) {
  const entry = parts[0]!
  const gmail = entry.part.server === 'gmail'
  const read = record(await tool(entry.part, gmail ? 'gmail_read' : 'outlook_read').run({ id: spec.id }, entry.api))
  const names = (value: unknown) =>
    Array.isArray(value) ? value.map(string).filter(Boolean).join(', ') : string(value)
  return {
    account: entry.id,
    id: string(read.id),
    from: string(read.from),
    to: names(read.to),
    cc: names(read.cc),
    subject: string(read.subject),
    date: new Date(Date.parse(string(read.date)) || 0).toISOString(),
    body: cut(string(read.body), BODY_MAX),
  }
}

/** Events between two times from every granted calendar (or the one named), in order of start. */
export async function pageEvents(
  parts: PageAccountPart[],
  spec: z.infer<typeof pageCalendarQuery>,
): Promise<PageEvent[]> {
  const max = spec.max ?? 100
  const range = { from: new Date(spec.from).toISOString(), to: new Date(spec.to).toISOString(), max }
  const found = await Promise.all(
    parts.map(async (entry) => {
      const google = entry.part.server === 'google-calendar'
      const events = list(
        await tool(entry.part, google ? 'calendar_list_events' : 'outlook_calendar_events').run(range, entry.api),
      )
      return events.map((event): PageEvent => {
        const start = string(event.start)
        return {
          account: entry.id,
          id: string(event.id),
          title: string(event.title) || 'Untitled event',
          start,
          end: string(event.end),
          allDay: /^\d{4}-\d{2}-\d{2}$/.test(start),
          location: string(event.location),
          organizer: string(event.organizer),
          attendees: list(event.attendees).length,
          meeting: string(event.meeting),
          link: string(event.link),
        }
      })
    }),
  )
  return found
    .flat()
    .filter((event) => event.id)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .slice(0, max)
}
