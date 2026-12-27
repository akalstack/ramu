import { chatReferences } from '@ramu/shared/chat/chatReferences'
import { inlineCodeFileLink, localFileLink } from '@ramu/shared/workspace/fileLinks'

export const FILE_SCHEME = 'ramu-file:'
export const SKILL_SCHEME = 'ramu-skill:'
export const QUOTE_SCHEME = 'ramu-quote:'
/** A thread named in a message, written the same everywhere (`threadLink`). */
export const THREAD_SCHEME = 'ramu-thread:'
/** A pull request chip in a sent message; the message itself links the pull request's web address. */
export const PULL_REQUEST_SCHEME = 'ramu-pull-request:'

const QUOTE_LENGTH = 60

/** A quote on one line, short enough for a chip, in a sent message and in the message box. */
export function shortQuote(label: string): string {
  const line = label.replace(/\s+/g, ' ').trim()
  return line.length > QUOTE_LENGTH ? `${line.slice(0, QUOTE_LENGTH - 1).trimEnd()}…` : line
}

/**
 * The `index`th quote of a sent message as a link the native view draws as a chip. Its words are escaped so they read
 * as written and name no file, and stay on one line short enough that a long message's preview never cuts the link.
 */
export function quoteLink(label: string, index: number): string {
  const words = shortQuote(label)
    .replace(/\[/g, '(')
    .replace(/]/g, ')')
    .replace(/`/g, "'")
    .replace(/[\\*_~<>#!|$@=]/g, '\\$&')
  return `[${words}](${QUOTE_SCHEME}${index})`
}

/**
 * A pull request chip's link (`[#12 Title](https://…)`) as the native view draws it: the same words, pointing at the
 * address through the app's own scheme, so it is drawn as a chip rather than as a web link.
 */
export function pullRequestChipLink(source: string, url: string): string {
  return `${source.slice(0, source.length - url.length - 1)}${PULL_REQUEST_SCHEME}${encodeURIComponent(url)})`
}

/** An image alone on its line; it is drawn as its own tappable image between the text, never by the native view. */
const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)\s*$/

/**
 * Explicit references (`@file`, `$skill`) become links, so the native view draws and opens them; fenced and inline code
 * are left alone, as chatReferences skips them. A workspace image needs the host to fetch it, which this view cannot:
 * one alone on its line is split out and drawn as an image, one inside a paragraph opens from a file chip.
 * `linked` says whether a path the reply names opens anything; one that does not stays code, or the words of its link.
 */
export function nativeMarkdownSource(text: string, linked: (href: string) => boolean = () => true): string {
  return chatReferences(text)
    .map((part) =>
      part.kind === 'text'
        ? writeForView(linkInlineFiles(part.text, linked))
        : part.kind === 'skill'
          ? `[${part.text}](${SKILL_SCHEME}${encodeURIComponent(part.target)})`
          : `[${part.text}](${FILE_SCHEME}${encodeURIComponent(part.target)})`,
    )
    .join('')
}

/** Inline code, which stays as written; a line break; or an image (its words, where it is). */
const VIEW_PART = /(`+)[^`\n]+?\1(?!`)|<br\s*\/?>|!\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"'\n]*["'])?\s*\)/gi

/**
 * What the native view reads differently from the desktop, outside code: it shows `<br>` as written, which is the only
 * line break a table cell can hold, and cannot fetch a workspace image inside a paragraph.
 */
function writeForView(text: string): string {
  return text
    .split(FENCED)
    .map((piece, index) =>
      index % 2
        ? piece
        : piece
            .split('\n')
            .map((line) =>
              IMAGE_LINE.test(line)
                ? line
                : line.replace(
                    VIEW_PART,
                    (whole, ticks: string | undefined, words: string, src: string | undefined) => {
                      if (ticks !== undefined) return whole
                      if (src === undefined) return '&#10;'
                      if (/^(https?:|data:image\/)/i.test(src)) return whole
                      return `[${words || src}](${FILE_SCHEME}${encodeURIComponent(src)})`
                    },
                  ),
            )
            .join('\n'),
    )
    .join('')
}

const APP_LINK = new RegExp(
  `\\[([^\\]\\n]*)\\]\\(((${FILE_SCHEME}|${SKILL_SCHEME}|${QUOTE_SCHEME}|${PULL_REQUEST_SCHEME})[^)\\s]*)\\)`,
  'g',
)

/**
 * A selection copied as Markdown, as it was written rather than as this view draws it: a reference link goes back to
 * the `@file`, `$skill`, file path in backticks or link to a path it came from, a quote chip to its words, a pull
 * request chip to its link, and the highlight markers a find added (`marked`) are taken out.
 */
export function copiedMarkdown(text: string, marked = false): string {
  const restored = text.replace(APP_LINK, (whole, words: string, url: string, scheme: string) => {
    if (scheme === PULL_REQUEST_SCHEME) {
      try {
        return `[${words}](${decodeURIComponent(url.slice(scheme.length))})`
      } catch {
        return whole
      }
    }
    if (scheme !== FILE_SCHEME) return words
    let target: string
    try {
      target = decodeURIComponent(url.slice(scheme.length))
    } catch {
      return whole
    }
    if (words.startsWith('@')) return words
    return words === target ? `\`${target}\`` : `[${words}](${target})`
  })
  return marked ? restored.replaceAll(/\[([^\]\n]*)\]\(ramu-find:\)/g, '$1').replace(/==([^=\n]+)==/g, '$1') : restored
}

const FENCED = /(^(?:```|~~~)[^\n]*\n[\s\S]*?(?:^(?:```|~~~)[^\n]*$|(?![\s\S])))/m
/** Inline code (its backticks, its text), or a Markdown link (its words, where it points), whichever comes first. */
const INLINE_PART = /(`+)([^`\n]+?)\1(?!`)|\[([^\]\n]+)\]\(([^)\s]+)\)/g

/** A link's target that is a path on the host rather than a web address or one of the app's own references. */
const localTarget = (href: string) => !/^[a-z][a-z\d+.-]*:\/\//i.test(href) && !!localFileLink(href)

/**
 * Each path in prose between fenced code blocks: a file in single backticks (`code`) or a Markdown link to a local path
 * (`link`, not an image), with what replaces it in the text.
 */
function eachPath(
  text: string,
  replace: (path: { kind: 'code' | 'link'; href: string; words: string }) => string | null,
) {
  return text
    .split(FENCED)
    .map((piece, index) =>
      index % 2
        ? piece
        : piece.replace(
            INLINE_PART,
            (whole, ticks: string | undefined, code: string, words: string, href: string, at: number) => {
              if (ticks !== undefined) {
                const path = ticks.length === 1 ? inlineCodeFileLink(code) : null
                return (path && replace({ kind: 'code', href: path, words: code })) ?? whole
              }
              if (/[!\\]/.test(piece[at - 1] ?? '') || !localTarget(href)) return whole
              return replace({ kind: 'link', href, words }) ?? whole
            },
          ),
    )
    .join('')
}

/**
 * The paths a reply names that the host is asked about before they read as links: files in backticks and Markdown links
 * to local paths. Explicit `@file` references are the person's own picks and are not asked about.
 */
export function markdownFileHrefs(text: string): string[] {
  const hrefs = new Set<string>()
  for (const part of chatReferences(text))
    if (part.kind === 'text')
      eachPath(part.text, ({ href }) => {
        hrefs.add(href)
        return null
      })
  return [...hrefs]
}

/**
 * A file named in backticks or linked to opens as a chip, as on the desktop, once `linked` says it opens; a Markdown
 * link to a path that does not keeps only its words. Fenced code is left exactly as written.
 */
function linkInlineFiles(text: string, linked: (href: string) => boolean): string {
  return eachPath(text, ({ kind, href, words }) =>
    linked(href)
      ? `[${kind === 'code' ? href : words}](${FILE_SCHEME}${encodeURIComponent(href)})`
      : kind === 'code'
        ? null
        : words,
  )
}

export type MarkdownPart =
  | { kind: 'text'; source: string }
  | { kind: 'code'; source: string; lang?: string; /** Its closing fence is not written yet. */ open?: boolean }
  | { kind: 'image'; src: string; alt: string }

/**
 * A reply cut around its fenced code blocks and the images alone on their lines. The native text view lays code
 * out with the prose, with no file header and no sideways scroll, and cannot open an image, so each is drawn as its own
 * block instead, also inside a list item, as the desktop and the React Native renderer draw them. A fence still being
 * written runs to the end, so its block is the same one from its first line to its last.
 */
export function splitCodeFences(source: string): MarkdownPart[] {
  const parts: MarkdownPart[] = []
  const lines = source.split('\n')
  let text: string[] = []
  const flush = () => {
    const joined = text.join('\n')
    if (joined.trim()) parts.push({ kind: 'text', source: joined })
    text = []
  }
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!
    const image = IMAGE_LINE.exec(line)
    if (image) {
      flush()
      parts.push({ kind: 'image', src: image[2]!, alt: image[1]! })
      continue
    }
    const open = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/.exec(line)
    if (!open) {
      text.push(line)
      continue
    }
    const fence = open[2]!
    const end = lines.findIndex((candidate, at) => {
      if (at <= index) return false
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(candidate)
      return !!close && close[1]![0] === fence[0] && close[1]!.length >= fence.length
    })
    flush()
    const last = end < 0 ? lines.length : end
    parts.push({
      kind: 'code',
      source: lines.slice(index + 1, last).join('\n'),
      ...(open[3] ? { lang: open[3] } : {}),
      ...(end < 0 ? { open: true } : {}),
    })
    index = last
  }
  flush()
  return parts
}

const FENCE_LINE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/
const ROW = /^\s*\|/
const rowCells = (line: string) =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)

/**
 * The end of a reply still being written, held back while what it starts cannot be drawn yet: a fence's own line, and a
 * table's heading until its divider arrives, which would otherwise show their raw marks for a moment. A divider half
 * written is completed, so the table appears once and only grows.
 */
export function holdPartial(text: string): string {
  const lines = text.split('\n')
  let fence: string | null = null
  for (const line of lines.slice(0, -1)) {
    const mark = FENCE_LINE.exec(line)
    if (!mark) continue
    if (!fence) fence = mark[1]!
    else if (!mark[2] && mark[1]![0] === fence[0] && mark[1]!.length >= fence.length) fence = null
  }
  const last = lines.at(-1)!
  if (fence) return /^\s*(`{1,2}|~{1,2})$/.test(last) ? lines.slice(0, -1).join('\n') : text
  if (/^\s*(`{1,2}|~{1,2}|(`{3,}|~{3,})[^`]*)$/.test(last)) return lines.slice(0, -1).join('\n')
  // The line the table would start at: the last one, or the one above a divider or an empty line being written.
  const above = lines.at(-2)
  const starts = (index: number) => !ROW.test(lines[index - 1] ?? '')
  if (ROW.test(last) && starts(lines.length - 1)) return lines.slice(0, -1).join('\n')
  if (above === undefined || !ROW.test(above) || !starts(lines.length - 2)) return text
  if (!last.trim()) return last === '' ? lines.slice(0, -2).join('\n') : text
  if (!/^\s*\|[\s|:-]*$/.test(last)) return text
  const written = rowCells(last)
  const divider = rowCells(above).map((_, index) => {
    const cell = (written[index] ?? '').trim()
    return /^:?-+:?$/.test(cell) ? cell : cell.startsWith(':') ? ':--' : '---'
  })
  return [...lines.slice(0, -1), `| ${divider.join(' | ')} |`].join('\n')
}
