import {
  BRIEF_DRAFT_MAX,
  BRIEF_MAIL_DAYS,
  BRIEF_MAIL_READ,
  BRIEF_MAIL_TEXT,
  briefAccountItems,
  briefMailPrompt,
  mailCandidates,
  meetingFlags,
  parseBriefMail,
  type BriefAccounts,
  type BriefAccountItem,
  type BriefReply,
  type CalendarEvent,
  type MailCandidate,
} from '@ramu/shared/briefAccounts'
import { list, record, string, type SuiteApi, type SuitePart } from '../connectors/suites/suite'
import { CALENDAR_SERVERS, MAIL_SERVERS } from '../connectors/suites/watch'

/** A mail or calendar part of an account the person chose for the brief, on and signed in. */
export interface BriefAccountPart {
  source: string
  /** The sign-in's address, or the connector's name when it has none. */
  account: string
  part: SuitePart
  api: SuiteApi
}

export interface BriefAccountsHost {
  parts(): Promise<BriefAccountPart[]>
  /** One model call on the host's maintenance model; its answer's text. */
  analyze(prompt: string): Promise<string>
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
}

interface Stored {
  day: string
  found: BriefAccounts
  /** Items the person dealt with: sent, or put away. */
  done: string[]
}

const STATE_KEY = 'morning-brief-accounts'
/** Newest inbox messages listed per mailbox before choosing what the pass reads. */
const MAIL_LISTED = 15
/** With no account to read, how long before looking again: the card asks every minute on each device. */
const EMPTY_AGAIN_MS = 10 * 60_000

function tool(part: SuitePart, name: string) {
  const found = part.tools.find((entry) => entry.name === name)
  if (!found) throw new Error(`${part.label} has no ${name} tool.`)
  return found
}

async function inbox({ source, account, part, api }: BriefAccountPart): Promise<MailCandidate[]> {
  const gmail = part.server === 'gmail'
  const answer = record(
    gmail
      ? await tool(part, 'gmail_search').run(
          {
            query: `in:inbox newer_than:${BRIEF_MAIL_DAYS}d -from:me -category:promotions -category:social -category:updates -category:forums`,
            max: MAIL_LISTED,
          },
          api,
        )
      : await tool(part, 'outlook_search').run({ max: MAIL_LISTED }, api),
  )
  return list(answer.messages).flatMap((message) => {
    const messageId = string(message.id)
    return messageId
      ? [
          {
            source,
            account,
            service: part.label,
            messageId,
            from: string(message.from),
            subject: string(message.subject),
            at: Date.parse(string(message.date)),
            text: string(gmail ? message.snippet : message.preview),
          },
        ]
      : []
  })
}

/** The message's text in place of its preview, cut to what the pass reads; the preview when it cannot be read. */
async function withText(message: MailCandidate, part: BriefAccountPart): Promise<MailCandidate> {
  try {
    const read = record(
      await tool(part.part, part.part.server === 'gmail' ? 'gmail_read' : 'outlook_read').run(
        { id: message.messageId },
        part.api,
      ),
    )
    const text = string(read.body).slice(0, BRIEF_MAIL_TEXT)
    return text ? { ...message, text } : message
  } catch {
    return message
  }
}

async function calendar({ source, account, part, api }: BriefAccountPart, now: number): Promise<CalendarEvent[]> {
  const end = new Date(now)
  end.setHours(24, 0, 0, 0)
  const range = { from: new Date(now).toISOString(), to: end.toISOString(), max: 50 }
  const google = part.server === 'google-calendar'
  const events = list(
    google
      ? await tool(part, 'calendar_list_events').run(range, api)
      : await tool(part, 'outlook_calendar_events').run(range, api),
  )
  const self = account.toLowerCase()
  return events.flatMap((event) => {
    const id = string(event.id)
    const startText = string(event.start)
    // A whole-day event has a date and no time: nothing to clash with or join.
    if (!id || /^\d{4}-\d{2}-\d{2}$/.test(startText)) return []
    const start = Date.parse(startText)
    const end = Date.parse(string(event.end))
    if (Number.isNaN(start) || Number.isNaN(end)) return []
    const attendees = list(event.attendees)
    // An invitation the person declined is not a meeting they go to.
    if (
      attendees.some((person) => string(person.email).toLowerCase() === self && string(person.response) === 'declined')
    )
      return []
    const notes = string(google ? event.description : event.preview).trim()
    const link = string(event.link)
    return [
      {
        source,
        account,
        service: part.label,
        id,
        title: string(event.title) || 'Untitled meeting',
        start,
        end,
        people: attendees.filter((person) => string(person.email).toLowerCase() !== self).length,
        prepared: notes.length > 0,
        ...(link ? { link } : {}),
      },
    ]
  })
}

/**
 * The brief's mail and calendar part. Once a day, with the brief, it reads the accounts the person chose: today's
 * meetings from the calendar alone, and recent mail through one bounded model call that picks what needs a reply and
 * drafts it. Nothing is sent from here: a draft goes out from Ramu's chat, whose send tool asks the person first.
 */
export class BriefAccountsReader {
  private reading: Promise<void> | null = null
  /** When the last look found no account to read. */
  private emptyAt = 0

  constructor(private readonly host: BriefAccountsHost) {}

  private stored(): Stored | null {
    return this.host.getState<Stored | null>(STATE_KEY, null)
  }

  /** Reads the chosen accounts for `day` once; again the same day only when nothing was read. */
  prepare(day: string, now = Date.now()): Promise<void> {
    if (this.stored()?.day === day || now - this.emptyAt < EMPTY_AGAIN_MS) return Promise.resolve()
    this.reading ??= this.read(day, now).finally(() => {
      this.reading = null
    })
    return this.reading
  }

  private async read(day: string, now: number): Promise<void> {
    const parts = await this.host.parts()
    if (!parts.length) {
      this.emptyAt = now
      return
    }
    this.emptyAt = 0
    const failed = new Set<string>()
    const mailboxes = parts.filter(({ part }) => MAIL_SERVERS.includes(part.server))
    const calendars = parts.filter(({ part }) => CALENDAR_SERVERS.includes(part.server))
    const attempt = async <T>(part: BriefAccountPart, work: () => Promise<T[]>): Promise<T[]> => {
      try {
        return await work()
      } catch {
        failed.add(part.account)
        return []
      }
    }
    const [mail, events] = await Promise.all([
      Promise.all(mailboxes.map((part) => attempt(part, () => inbox(part)))),
      Promise.all(calendars.map((part) => attempt(part, () => calendar(part, now)))),
    ])
    const candidates = await Promise.all(
      mailCandidates(mail.flat(), now)
        .slice(0, BRIEF_MAIL_READ)
        .map((message) =>
          withText(
            message,
            mailboxes.find((part) => part.source === message.source)!,
          ),
        ),
    )
    let replies: BriefReply[] = []
    if (candidates.length)
      try {
        replies = parseBriefMail(await this.host.analyze(briefMailPrompt(candidates, now)), candidates)
      } catch {
        // The meetings still show; mail is read again with tomorrow's brief.
        for (const message of candidates) failed.add(message.account)
      }
    this.host.setState(STATE_KEY, {
      day,
      found: briefAccountItems(replies, meetingFlags(events.flat(), now), [...failed]),
      done: [],
    } satisfies Stored)
  }

  /** The day's part as the person left it: without what they sent or put away, with their edits to drafts. */
  today(day: string): BriefAccounts | null {
    const stored = this.stored()
    if (stored?.day !== day) return null
    const done = new Set(stored.done)
    const items = stored.found.items.filter((item) => !done.has(item.id))
    return {
      items,
      count: stored.found.count - (stored.found.items.length - items.length),
      failed: stored.found.failed,
    }
  }

  private item(id: string): { stored: Stored; item: BriefAccountItem } {
    const stored = this.stored()
    const item = stored?.found.items.find((entry) => entry.id === id)
    if (!stored || !item || stored.done.includes(id)) throw new Error('That was already dealt with.')
    return { stored, item }
  }

  /** Keeps the person's edit to a draft, so it opens as they left it on every device. */
  saveDraft(id: string, draft: string): void {
    const { stored, item } = this.item(id)
    if (item.kind !== 'reply') throw new Error('Only a reply has a draft.')
    const text = draft.slice(0, BRIEF_DRAFT_MAX)
    this.host.setState(STATE_KEY, {
      ...stored,
      found: {
        ...stored.found,
        items: stored.found.items.map((entry) => (entry.id === id ? { ...item, draft: text } : entry)),
      },
    } satisfies Stored)
  }

  /** Puts an item away for the day. */
  done(id: string): void {
    const { stored } = this.item(id)
    this.host.setState(STATE_KEY, { ...stored, done: [...stored.done, id] } satisfies Stored)
  }

  /**
   * The reply as the message Ramu's chat gets to send it, with the draft saved as given; the item is put away. The
   * chat's send tool asks the person before anything leaves.
   */
  send(id: string, draft: string): { prompt: string; subject: string } {
    this.saveDraft(id, draft)
    const { item } = this.item(id)
    if (item.kind !== 'reply') throw new Error('Only a reply can be sent.')
    this.done(id)
    const gmail = item.source.endsWith(':gmail')
    const subject = /^re:/i.test(item.subject) ? item.subject : `Re: ${item.subject}`
    const prompt = [
      `Send this reply from the person's ${item.service} account ${item.account} with ${gmail ? 'gmail_send' : 'outlook_send'}: to ${JSON.stringify(item.to)}, subject ${JSON.stringify(subject)}, replyTo ${JSON.stringify(item.messageId)}. The person wrote and checked the body in the morning brief; send it exactly as it is, without changing a word, and say once it is sent.`,
      `<body>\n${draft.slice(0, BRIEF_DRAFT_MAX)}\n</body>`,
    ].join('\n\n')
    return { prompt, subject: item.subject }
  }
}
