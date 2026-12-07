import { z } from 'zod'

/** Markdown for a Doc: long reports fit, a book does not. */
export const DOC_MAX_SOURCE = 200_000

const docSource = z
  .string({ error: 'Write the doc as Markdown in source.' })
  .max(DOC_MAX_SOURCE, `A doc is at most ${DOC_MAX_SOURCE / 1000} KB of Markdown.`)
  .refine((text) => text.trim().length > 0, 'Write the doc as Markdown in source.')

/** Reads a Doc's Markdown from tool input or an edit, with the problem as a sentence the author can act on. */
export function parseDocSource(source: unknown): string {
  const result = docSource.safeParse(source)
  if (result.success) return result.data
  throw new Error(result.error.issues[0]?.message ?? 'Write the doc as Markdown in source.')
}

/** The most rows a page's data source query returns. */
export const DATA_SOURCE_ROWS_MAX = 5000
/** What a page names a connector's data source by, such as `grafana`. */
export const DATA_SOURCE_ID = /^[a-z][a-z0-9-]{0,39}$/
const queryValue = z.union([
  z.string().max(4000),
  z.number(),
  z.boolean(),
  z.record(z.string().max(60), z.union([z.string().max(2000), z.number(), z.boolean()])),
])
const FIELDS_MAX = 20
const fewFields = (value: object) => Object.keys(value).length <= FIELDS_MAX + 2
const columnName = z.string().trim().min(1).max(60)
/** What a page's code asks a data source for: its query fields, and the columns it wants back. */
export const pageServiceQuery = z
  .object({ id: z.string().regex(DATA_SOURCE_ID, 'Name a data source such as grafana.') })
  .catchall(queryValue)
  .extend({ columns: z.array(columnName).min(1).max(30) })
  .refine(fewFields, `A data source query has at most ${FIELDS_MAX} fields.`)

/** The most messages one mail search of a page returns. */
export const PAGE_MAIL_MAX = 50
/** The most events one calendar read of a page returns. */
export const PAGE_EVENTS_MAX = 250
/** A day or a moment a page names, such as 2026-12-01 or 2026-12-01T09:00:00Z. */
const pageWhen = z
  .string()
  .trim()
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Give a date such as 2026-12-01 or an ISO date-time.')
/** Which granted account a call reads, by connector id; every granted one when absent. */
const pageAccount = z.string().min(1).max(120).optional()
/** A page's mail search: headers and snippets, newest first. */
export const pageMailQuery = z
  .object({
    query: z.string().max(300).optional(),
    label: z.string().max(100).optional(),
    folder: z.string().max(100).optional(),
    from: pageWhen.optional(),
    to: pageWhen.optional(),
    unread: z.boolean().optional(),
    max: z.number().int().min(1).max(PAGE_MAIL_MAX).optional(),
    account: pageAccount,
  })
  .strict()
/** One message a page opens to show its text. */
export const pageMailRead = z.object({ id: z.string().min(1).max(400), account: z.string().min(1).max(120) }).strict()
/** A page's calendar read: events between two times. */
export const pageCalendarQuery = z
  .object({
    from: pageWhen,
    to: pageWhen,
    max: z.number().int().min(1).max(PAGE_EVENTS_MAX).optional(),
    account: pageAccount,
  })
  .strict()
