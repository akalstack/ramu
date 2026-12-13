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
