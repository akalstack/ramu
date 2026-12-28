// What a tool call was given and what it returned, as text to read: a short preview in the thread, and the whole of it
// when opened. The same words on every device.
import type { AgentContent } from '../types'

/** One piece of an output. `more` names the whole of one whose start alone is here (see `toolPictures`). */
export interface ToolLogPart {
  text: string
  more?: string
  /** How many lines the whole has, when only its start is here. */
  lines?: number
}

export interface ToolOutput {
  parts: ToolLogPart[]
  /** Only a shortened copy was saved, so there is no more to read. */
  shortened?: true
}

/** A result's summary is cut to this many characters and an ellipsis, or around one for a failure. */
const SUMMARY_LIMIT = 400

/** What a call returned: the text it saved, or its short summary when that is all there is. */
export function toolOutput(content: AgentContent[] | undefined, summary: string | undefined): ToolOutput {
  const parts = (content ?? []).flatMap((item): ToolLogPart[] =>
    item.type === 'text' && item.text
      ? [
          {
            text: item.text,
            ...(item.more ? { more: item.more } : {}),
            ...(item.lines ? { lines: item.lines } : {}),
          },
        ]
      : item.type === 'terminal' && item.output
        ? [{ text: item.output }]
        : item.type === 'resource' && item.text
          ? [{ text: item.text }]
          : [],
  )
  if (parts.length) return { parts }
  if (!summary) return { parts: [] }
  const shortened = summary.length >= SUMMARY_LIMIT - 1 && (summary.endsWith('…') || summary.includes('\n…\n'))
  return { parts: [{ text: summary }], ...(shortened ? { shortened } : {}) }
}

/** The text of an output so far, its pieces one under another. */
export const toolOutputText = (parts: readonly Pick<ToolLogPart, 'text'>[]): string =>
  parts.map((part) => part.text).join('\n')

/** How many lines the whole output has, or null when a piece left on the host does not say. */
export function toolOutputLines(parts: readonly ToolLogPart[]): number | null {
  let total = 0
  for (const part of parts) {
    if (part.more && !part.lines) return null
    total += part.lines ?? lineCount(part.text)
  }
  return total
}

/**
 * What a call was given. A shell command reads as the command itself, with its real line breaks rather than `\n` inside
 * JSON, and its other options under it. Other JSON objects are indented for readability; anything else stays as sent.
 */
export function toolInputText(input: string | undefined, shell: boolean): string | undefined {
  if (!input) return input
  let parsed: unknown
  try {
    parsed = JSON.parse(input)
  } catch {
    return input
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return input
  if (shell) {
    // The description is the row's title.
    const { command, description: _title, ...options } = parsed as Record<string, unknown>
    if (typeof command === 'string' && command) {
      const rest = Object.entries(options).map(
        ([name, value]) => `${name}: ${typeof value === 'string' ? value : JSON.stringify(value)}`,
      )
      return rest.length ? `${command}\n\n${rest.join('\n')}` : command
    }
    return input
  }
  return JSON.stringify(parsed, null, 2)
}

/** What a call was given, in the parts it is drawn in: a command, its options or an object's fields, or plain text. */
export interface ToolAsk {
  command?: string
  fields: { name: string; value: string }[]
  text?: string
  /** The text exactly as it was given, for copying, where `text` is laid out to read. */
  source?: string
}

/** A field's name as words: "file_path" and "filePath" both read "File path". */
const fieldName = (name: string) => {
  const words = name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
  return words ? words[0]!.toUpperCase() + words.slice(1) : name
}

/** More fields than this read better as the object they came in. */
const MAX_FIELDS = 20

export function toolAsk(input: string | undefined, shell: boolean): ToolAsk | undefined {
  if (!input?.trim()) return undefined
  const plain: ToolAsk = shell ? { command: input, fields: [] } : { fields: [], text: input }
  let parsed: unknown
  try {
    parsed = JSON.parse(input)
  } catch {
    // Half of an object, still arriving or cut short, is no command.
    return /^\s*\{\s*"/.test(input) ? { fields: [], text: input } : plain
  }
  if (Array.isArray(parsed) && parsed.length && !shell)
    return { fields: [], text: JSON.stringify(parsed, null, 2), source: input }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return plain
  const { command, description: _title, ...rest } = parsed as Record<string, unknown>
  const ran = shell && typeof command === 'string' && command ? command : undefined
  // A command's description is the row's title.
  const entries = Object.entries(ran ? rest : (parsed as Record<string, unknown>)).filter(
    ([, value]) => value !== undefined && value !== null && value !== '',
  )
  if (entries.length > MAX_FIELDS) return { command: ran, fields: [], text: toolInputText(input, false) }
  return {
    ...(ran ? { command: ran } : {}),
    fields: entries.map(([name, value]) => ({
      name: fieldName(name),
      value: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
    })),
  }
}

/** A longer output is never searched for a diff: it is drawn plain. */
const MAX_DIFF_CHARACTERS = 60_000

/**
 * The lines a printed diff added and removed, by line number from 0; empty when there is no diff in the text. Only the
 * lines a hunk's own header counts are named, so a list that starts with dashes beside a diff stays plain.
 */
export function diffLines(text: string): Map<number, 'add' | 'del'> {
  const found = new Map<number, 'add' | 'del'>()
  if (text.length > MAX_DIFF_CHARACTERS || !text.includes('@@ -')) return found
  let before = 0
  let after = 0
  text.split('\n').forEach((line, index) => {
    if (before <= 0 && after <= 0) {
      const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line)
      if (!hunk) return
      before = Number(hunk[1] ?? 1)
      after = Number(hunk[2] ?? 1)
    } else if (line.startsWith('+')) {
      after--
      found.set(index, 'add')
    } else if (line.startsWith('-')) {
      before--
      found.set(index, 'del')
    } else if (!line.startsWith('\\')) {
      before--
      after--
    }
  })
  return found
}

const splitLines = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')

export const lineCount = (text: string): number => (text ? splitLines(text).length : 0)

/** The longest piece of a line one row draws; a longer line goes on in rows under it, so none can stall the list. */
export const LOG_ROW_CHARACTERS = 1_000

/** A text as rows for a list that draws only what is on screen. Only a line's first row has its number. */
export function logRows(text: string): { line?: number; text: string }[] {
  if (!text) return []
  return splitLines(text).flatMap((line, index) => {
    const rows: { line?: number; text: string }[] = []
    let start = 0
    do {
      let end = Math.min(line.length, start + LOG_ROW_CHARACTERS)
      // Never between the two halves of one character, such as an emoji.
      if (end < line.length && /[\uD800-\uDBFF]/.test(line[end - 1]!)) end--
      rows.push({ ...(start === 0 ? { line: index + 1 } : {}), text: line.slice(start, end) })
      start = end
    } while (start < line.length)
    return rows
  })
}

/** How many lines an opened call shows of what it was given and of what it printed, before Show all. */
export const ASKED_LINES = 3
export const PRINTED_LINES = 6
/** The lines of an edit it shows. */
export const DIFF_LINES = 12
/** A preview draws no longer line than this, so one very long line cannot stall the row it opens in. */
const PREVIEW_LINE = 300
/** About what one line of a narrow phone holds, for text that wraps. */
const WRAPPED_LINE = 48

export interface ToolPreview {
  text: string
  /** There is more than `text`, so Show all is offered. */
  cut: boolean
  /** How many lines the whole has; null when that is not known. */
  lines: number | null
  /** Sentences, which wrap. Anything else keeps its lines and scrolls sideways. */
  prose: boolean
}

/** `text` up to `end`, never between the two halves of one character, such as an emoji. */
const cutAt = (text: string, end: number) => text.slice(0, /[\uD800-\uDBFF]/.test(text[end - 1] ?? '') ? end - 1 : end)

/**
 * Whether a text reads as sentences rather than code, a list or a table: most of its long lines are words, with no
 * indentation and few of the signs code is made of.
 */
export function readsAsProse(text: string): boolean {
  const long = splitLines(text.slice(0, 4_000)).filter((line) => line.length > WRAPPED_LINE)
  if (!long.length) return false
  const sentences = long.filter((line) => {
    const signs = line.match(/[{}()<>[\]=;|\\/_$@#*`~^+]|\s{2,}|::|\d+:/g)?.length ?? 0
    const words = line.match(/(?:^|\s)[\p{L}'’“"]+[,.:!?”"]?(?=\s|$)/gu)?.length ?? 0
    return /^\S/.test(line) && signs <= line.length / 50 && words >= line.length / 12
  })
  return sentences.length * 2 > long.length
}

/** The start of a text as an opened call shows it. `total` is how many lines the whole has, when `text` is only its start. */
export function toolPreview(
  text: string,
  limit: number,
  total: number | null = lineCount(text),
  prose = readsAsProse(text),
): ToolPreview {
  const all = splitLines(text)
  let room = prose ? limit * WRAPPED_LINE : Infinity
  const shown: string[] = []
  let cut = false
  for (const line of all.slice(0, limit)) {
    if (room <= 0) break
    const most = Math.min(room, prose ? Infinity : PREVIEW_LINE)
    if (line.length > most) cut = true
    shown.push(line.length > most ? `${cutAt(line, most).trimEnd()}…` : line)
    room -= Math.max(line.length, 1)
  }
  return { text: shown.join('\n'), cut: cut || total === null || total > shown.length, lines: total, prose }
}

/** What Show all says: how many lines there are, when that is known and more than the preview has. */
export function showAllLabel(
  { text, lines }: Pick<ToolPreview, 'text' | 'lines'>,
  say: (text: string, values?: Record<string, string>) => string,
): string {
  return lines && lines > lineCount(text) ? say('Show all {0} lines', { 0: String(lines) }) : say('Show all')
}

/**
 * A failure's own words, within `limit` lines: how it ended (its exit code) first, then the end of what it printed,
 * where the reason stands.
 */
export function failureText(text: string, limit = PRINTED_LINES): string {
  const lines = splitLines(text).filter((line) => line.trim())
  if (lines.length <= limit) return lines.join('\n')
  const [first = ''] = lines
  return /^(?:exit code|error)\b/i.test(first)
    ? [first, ...lines.slice(1 - limit)].join('\n')
    : lines.slice(-limit).join('\n')
}
