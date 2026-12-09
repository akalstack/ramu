// What the host reads from the Google and Microsoft connectors to start routines without a model: new mail and
// meetings about to start. It calls the parts' own read tools with the signed-in account's API, so a routine sees the
// same fields an agent would, and hands each item to the routine service, which decides what is new.
import type { ConnectorItem, ConnectorRead } from '../../background/routines'
import { list, record, segment, string, type SuiteApi, type SuitePart } from './suite'
import { GMAIL } from './google'
import { GRAPH } from './microsoft'

/** One part that is on and signed in, as `ConnectorService.suiteParts` lists it. */
export interface WatchedPart {
  source: string
  part: SuitePart
  api: SuiteApi
}

export const MAIL_SERVERS = ['gmail', 'outlook']
export const CALENDAR_SERVERS = ['google-calendar', 'outlook-calendar']

/** Newest inbox messages read per look; mail beyond them that arrives between two looks is rare. */
const MAIL_PER_LOOK = 25
/**
 * Only mail this recent counts. Archiving newer mail can bring an older message back into the newest few, and a host
 * that was off for days should not start a run for each message it missed.
 */
const MAIL_RECENT_MS = 2 * 86_400_000

function tool(part: SuitePart, name: string) {
  const found = part.tools.find((entry) => entry.name === name)
  if (!found) throw new Error(`${part.label} has no ${name} tool.`)
  return found
}

/** Whether a message's sender or subject contains `match`, ignoring case; empty takes any. */
export function mailMatches(match: string | undefined, from: string, subject: string): boolean {
  const wanted = (match ?? '').trim().toLowerCase()
  return !wanted || from.toLowerCase().includes(wanted) || subject.toLowerCase().includes(wanted)
}

/** The newest inbox mail in every mailbox that is on, matching the routine's sender or subject text. */
export async function newMail(parts: WatchedPart[], match: string | undefined, now: number): Promise<ConnectorRead> {
  const mailboxes = parts.filter(({ part }) => MAIL_SERVERS.includes(part.server))
  const lists = await Promise.all(
    mailboxes.map(async ({ source, part, api }): Promise<ConnectorItem[]> => {
      const gmail = part.server === 'gmail'
      const answer = record(
        gmail
          ? await tool(part, 'gmail_search').run({ query: 'in:inbox newer_than:2d', max: MAIL_PER_LOOK }, api)
          : await tool(part, 'outlook_search').run({ max: MAIL_PER_LOOK }, api),
      )
      return list(answer.messages)
        .map((message) => ({
          id: string(message.id),
          thread: string(gmail ? message.threadId : message.conversationId),
          from: string(message.from),
          subject: string(message.subject),
          date: string(message.date),
          preview: string(gmail ? message.snippet : message.preview),
        }))
        .filter((message) => {
          const at = Date.parse(message.date)
          return (
            message.id &&
            (Number.isNaN(at) || now - at <= MAIL_RECENT_MS) &&
            mailMatches(match, message.from, message.subject)
          )
        })
        .map((message) => ({
          key: `mail:${source}:${message.id}`,
          source,
          summary: `${part.label} · ${message.from} · ${message.subject}`,
          fields: { mailbox: part.label, ...message },
        }))
    }),
  )
  return { items: lists.flat(), sources: mailboxes.map(({ source }) => source) }
}

/**
 * Meetings in every calendar that is on whose start is at most `minutesBefore` away. The start is part of each key,
 * so a moved meeting starts one more run before its new time.
 */
export async function meetingsSoon(parts: WatchedPart[], minutesBefore: number, now: number): Promise<ConnectorRead> {
  const calendars = parts.filter(({ part }) => CALENDAR_SERVERS.includes(part.server))
  const until = now + minutesBefore * 60_000
  const lists = await Promise.all(
    calendars.map(async ({ source, part, api }): Promise<ConnectorItem[]> => {
      const range = { from: new Date(now).toISOString(), to: new Date(until).toISOString(), max: 100 }
      const events = list(
        part.server === 'google-calendar'
          ? await tool(part, 'calendar_list_events').run(range, api)
          : await tool(part, 'outlook_calendar_events').run(range, api),
      )
      return events.flatMap((event) => {
        const start = string(event.start)
        const at = Date.parse(start)
        const id = string(event.id)
        // A whole-day event has a date and no time, so it has no moment to prepare for.
        if (!id || /^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(at) || at <= now || at > until) return []
        const title = string(event.title) || 'Untitled meeting'
        return [
          {
            key: `meeting:${source}:${id}:${at}`,
            source,
            summary: `${part.label} · ${title} · ${new Date(at).toISOString()}`,
            fields: {
              calendar: part.label,
              ...event,
              title,
              start: new Date(at).toISOString(),
              minutesUntilStart: Math.round((at - now) / 60_000),
            },
          },
        ]
      })
    }),
  )
  return { items: lists.flat(), sources: calendars.map(({ source }) => source) }
}

/** Sent messages looked at per mailbox and check; older mail than the newest few is rarely still awaited. */
const SENT_PER_LOOK = 20
/** Mail sent longer ago than this is not followed up any more. */
const SENT_WINDOW_DAYS = 30

/** A sent message nobody has answered, as Needs you lists it. */
export interface UnansweredMail {
  /** `<source>:<conversation>`, stable while the conversation waits. */
  key: string
  mailbox: string
  to: string
  subject: string
  sentAt: number
  url: string
}

/** The address in `Name <address>`, or the text itself. */
const address = (value: string) => (/<([^>]+)>/.exec(value)?.[1] ?? value).trim()

/**
 * Mail the person sent more than `afterDays` ago (and within the last month) whose conversation has nothing newer
 * than their own message: nobody answered. It reads only headers, with the signed-in account's API, and no model.
 */
export async function unansweredMail(parts: WatchedPart[], afterDays: number, now: number): Promise<UnansweredMail[]> {
  const before = now - afterDays * 86_400_000
  const after = now - SENT_WINDOW_DAYS * 86_400_000
  const mailboxes = parts.filter(({ part }) => MAIL_SERVERS.includes(part.server))
  const lists = await Promise.all(
    mailboxes.map(({ source, part, api }) =>
      (part.server === 'gmail' ? gmailUnanswered : outlookUnanswered)(api, { before, after, afterDays }).then(
        (found) => found.map((mail) => ({ ...mail, key: `${source}:${mail.key}`, mailbox: part.label })),
        // One mailbox failing (signed out meanwhile, a quota) leaves the others' results.
        () => [],
      ),
    ),
  )
  return lists.flat()
}

type Window = { before: number; after: number; afterDays: number }
type Found = Omit<UnansweredMail, 'mailbox'>

async function gmailUnanswered(api: SuiteApi, window: Window): Promise<Found[]> {
  const sent = await api.json(`${GMAIL}/messages`, {
    query: { q: `in:sent older_than:${window.afterDays}d newer_than:${SENT_WINDOW_DAYS}d`, maxResults: SENT_PER_LOOK },
  })
  const threads = [...new Set(list(sent.messages).map((entry) => string(entry.threadId)))].filter(Boolean)
  const found = await Promise.all(
    threads.map(async (id): Promise<Found | null> => {
      const thread = await api.json(`${GMAIL}/threads/${segment(id)}`, {
        query: { format: 'metadata', metadataHeaders: ['To', 'Subject'] },
      })
      const last = list(thread.messages).at(-1)
      if (!last || !Array.isArray(last.labelIds) || !last.labelIds.includes('SENT')) return null
      const sentAt = Number(string(last.internalDate))
      if (!Number.isFinite(sentAt) || sentAt > window.before || sentAt < window.after) return null
      const headers = list(record(last.payload).headers)
      const header = (name: string) =>
        string(headers.find((entry) => string(entry.name).toLowerCase() === name.toLowerCase())?.value)
      const to = address(header('To').split(',')[0] ?? '')
      if (!to) return null
      return {
        key: id,
        to,
        subject: header('Subject'),
        sentAt,
        url: `https://mail.google.com/mail/u/0/#all/${segment(id)}`,
      }
    }),
  )
  return found.filter((entry): entry is Found => !!entry)
}

async function outlookUnanswered(api: SuiteApi, window: Window): Promise<Found[]> {
  const since = new Date(window.after).toISOString()
  const [sent, inbox] = await Promise.all([
    api.json(`${GRAPH}/me/mailFolders/sentitems/messages`, {
      query: {
        $top: SENT_PER_LOOK,
        $select: 'subject,toRecipients,sentDateTime,conversationId,webLink',
        $orderby: 'sentDateTime desc',
      },
    }),
    api.json(`${GRAPH}/me/mailFolders/inbox/messages`, {
      query: {
        $top: 50,
        $select: 'conversationId,receivedDateTime',
        $filter: `receivedDateTime ge ${since}`,
        $orderby: 'receivedDateTime desc',
      },
    }),
  ])
  const answered = new Map<string, number>()
  for (const entry of list(inbox.value)) {
    const at = Date.parse(string(entry.receivedDateTime))
    const id = string(entry.conversationId)
    if (id && at > (answered.get(id) ?? 0)) answered.set(id, at)
  }
  const seen = new Set<string>()
  return list(sent.value).flatMap((entry): Found[] => {
    const id = string(entry.conversationId)
    const sentAt = Date.parse(string(entry.sentDateTime))
    // The newest message sent in a conversation is the one that waits.
    if (!id || seen.has(id)) return []
    seen.add(id)
    if (Number.isNaN(sentAt) || sentAt > window.before || sentAt < window.after) return []
    if ((answered.get(id) ?? 0) > sentAt) return []
    const to = address(string(record(record(list(entry.toRecipients)[0]).emailAddress).address))
    if (!to) return []
    return [{ key: id, to, subject: string(entry.subject), sentAt, url: string(entry.webLink) }]
  })
}
