import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'

// The tree's node types, read from the parser so its types package needs no entry of its own.
type Root = ReturnType<typeof fromMarkdown>
type RootContent = Root['children'][number]
type Nodes = Root | RootContent
type Parents = Extract<Nodes, { children: unknown }>
type Table = Extract<RootContent, { type: 'table' }>

/**
 * How an app takes formatting: WhatsApp, Slack and Discord read their own marks in the text, Telegram takes the styles
 * beside plain text, and `plain` is for fields that show none.
 */
export type ChatFormat = 'whatsapp' | 'slack' | 'discord' | 'telegram' | 'plain'

/** A Telegram `MessageEntity`; offsets count UTF-16 units, as string lengths do. */
interface TextEntity {
  type: 'bold' | 'italic' | 'strikethrough' | 'code' | 'pre' | 'blockquote' | 'text_link'
  offset: number
  length: number
  url?: string
  language?: string
}

export interface ChatMessage {
  text: string
  /** Set for Telegram only, when the text has styles. */
  entities?: TextEntity[]
}

type Style =
  | { kind: 'bold' | 'italic' | 'strike' | 'code' | 'quote' }
  | { kind: 'pre'; language: string }
  | { kind: 'link'; url: string }
  | { kind: 'heading'; level: number }

/** Text with the styles around it, outermost first. `raw` text is an address, which is never escaped. */
interface Run {
  text: string
  styles: Style[]
  raw?: boolean
}

/** A letter or digit of a script that puts spaces between words, where a mark beside one does not format. */
const WORD = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}]/u
const WEB_LINK = /^(https?|mailto|tel):/i
/** Telegram refuses a link to a host without a dot, such as `localhost`. */
const TELEGRAM_LINK = /^(https?:\/\/[^/?#\s]+\.[^/?#\s]+|mailto:|tel:)/i

/**
 * An agent's Markdown as the messages one app shows: its own marks or entities, no part over `limit`, and a part that
 * ends inside a style or a code block closes it and the next one opens it again.
 */
export function chatMessages(markdown: string, format: ChatFormat, limit: number): ChatMessage[] {
  let rest: Run[]
  try {
    rest = toRuns(markdown, format)
  } catch {
    // Markdown nested too deeply to walk still goes out, as written.
    rest = [{ text: markdown, styles: [] }]
  }
  const messages: ChatMessage[] = []
  rest = trimRuns(rest)
  while (rest.length) {
    let message = render(rest, format)
    if (message.text.length <= limit) {
      messages.push(message)
      break
    }
    const at = cutAt(rest, format, limit)
    message = render(trimRuns(slice(rest, 0, at)), format)
    if (message.text) messages.push(message)
    // The space a line was broken at does not start the next part.
    rest = trimRuns(slice(rest, plainOf(rest)[at] === ' ' ? at + 1 : at))
  }
  return messages
}

/** The first message only, for an edit or a caption, which cannot go on into another. */
export const chatMessage = (markdown: string, format: ChatFormat, limit: number): ChatMessage =>
  chatMessages(markdown, format, limit)[0] ?? { text: markdown.slice(0, limit) }

function toRuns(markdown: string, format: ChatFormat): Run[] {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm({ singleTilde: false })],
    mdastExtensions: [gfmFromMarkdown()],
  })
  const definitions = new Map<string, string>()
  for (const node of tree.children) if (node.type === 'definition') definitions.set(node.identifier, node.url)
  const used = new Set<string>()
  const runs: Run[] = []
  const emit = (text: string, styles: Style[], raw?: boolean) => {
    if (text) runs.push({ text, styles, ...(raw ? { raw } : {}) })
  }
  const add = (styles: Style[], style: Style) =>
    styles.some((item) => item.kind === style.kind) ? styles : [...styles, style]
  const source = (node: Nodes) => markdown.slice(node.position?.start.offset, node.position?.end.offset)

  /** Blocks one after another, with a blank line between them only where the source had one. */
  const blocks = (nodes: RootContent[], styles: Style[], depth: number) => {
    let previous: RootContent | undefined
    for (const node of nodes) {
      if (node.type === 'definition' && used.has(node.identifier)) continue
      if (previous) {
        const gap = (node.position?.start.line ?? 0) - (previous.position?.end.line ?? 0)
        emit(gap > 1 ? '\n\n' : '\n', styles)
      }
      visit(node, styles, depth)
      previous = node
    }
  }
  const inline = (node: Parents, styles: Style[]) => {
    for (const child of node.children) visit(child, styles, 0)
  }

  /** `2*3*4` and `__init__` are text, though Markdown reads them as emphasis. */
  const literal = (node: Parents, marker: number) => {
    const { start, end } = node.position!
    const from = start.offset!
    const to = end.offset!
    const word = (index: number) => WORD.test(markdown[index] ?? '')
    if (word(from - 1) && word(from + marker) && word(to - marker - 1) && word(to)) return true
    return markdown.startsWith('__', from) && /^\w+$/.test(markdown.slice(from + 2, to - 2))
  }
  const emphasis = (node: Parents, style: Style, marker: number, styles: Style[]) => {
    if (!literal(node, marker)) return inline(node, add(styles, style))
    const mark = source(node).slice(0, marker)
    emit(mark, styles)
    inline(node, styles)
    emit(mark, styles)
  }

  /** A link or a picture; a path on this host means nothing on a phone, so only its words are kept. */
  const link = (url: string, label: () => void, styles: Style[]) => {
    const from = runs.length
    label()
    const words = runs
      .slice(from)
      .map((run) => run.text)
      .join('')
    if (!WEB_LINK.test(url)) {
      if (!words) emit(url.split(/[\\/]/).at(-1) ?? '', styles)
      return
    }
    const bare = (text: string) => text.replace(/^(mailto:|tel:|https?:\/\/)/i, '').replace(/\/$/, '')
    if (!words || bare(words) === bare(url)) {
      runs.length = from
      return emit(words || url, styles, true)
    }
    const labelled = format === 'slack' || format === 'discord' || (format === 'telegram' && TELEGRAM_LINK.test(url))
    if (!labelled) return emit(` (${url})`, styles, true)
    const style: Style = { kind: 'link', url }
    for (const run of runs.slice(from))
      run.styles = [...run.styles.slice(0, styles.length), style, ...run.styles.slice(styles.length)]
  }

  const table = (node: Table, styles: Style[]) => {
    const [head, ...rows] = node.children
    const bold = add(styles, { kind: 'bold' })
    const cells = (row: Table['children'][number], around: Style[], between: string) =>
      row.children.forEach((cell, index) => {
        if (index) emit(between, around)
        inline(cell, around)
      })
    if (!head) return
    if (!rows.length) return cells(head, bold, ' · ')
    if (head.children.length <= 2) {
      cells(head, bold, ': ')
      for (const row of rows) {
        emit('\n• ', styles)
        cells(row, styles, ': ')
      }
      return
    }
    rows.forEach((row, index) => {
      if (index) emit('\n\n', styles)
      const [first, ...others] = row.children
      if (first) inline(first, bold)
      others.forEach((cell, column) => {
        if (!cell.children.length) return
        emit('\n', styles)
        inline(head.children[column + 1]!, styles)
        emit(': ', styles)
        inline(cell, styles)
      })
    })
  }

  const visit = (node: RootContent, styles: Style[], depth: number): void => {
    switch (node.type) {
      case 'text':
        return emit(node.value, styles)
      case 'break':
        return emit('\n', styles)
      case 'paragraph':
      case 'tableCell':
        return inline(node, styles)
      case 'strong':
        return emphasis(node, { kind: 'bold' }, 2, styles)
      case 'emphasis':
        return emphasis(node, { kind: 'italic' }, 1, styles)
      case 'delete':
        return emphasis(node, { kind: 'strike' }, 2, styles)
      case 'inlineCode':
        return emit(node.value, add(styles, { kind: 'code' }))
      case 'code':
        return emit(node.value || ' ', add(styles, { kind: 'pre', language: node.lang ?? '' }))
      case 'heading':
        return inline(
          node,
          add(
            styles,
            format === 'discord' && node.depth <= 3 ? { kind: 'heading', level: node.depth } : { kind: 'bold' },
          ),
        )
      case 'blockquote':
        return blocks(node.children, add(styles, { kind: 'quote' }), depth)
      case 'thematicBreak':
        return emit('———', styles)
      case 'list': {
        const native = format === 'whatsapp' || format === 'discord'
        const bullet = depth ? '◦' : native ? '-' : '•'
        const indent = '  '.repeat(depth)
        node.children.forEach((item, index) => {
          if (index) emit('\n', styles)
          const number = node.ordered ? `${(node.start ?? 1) + index}.` : ''
          const box = item.checked === true ? '☑' : item.checked === false ? '☐' : ''
          emit(`${indent}${[number || (box ? '' : bullet), box].filter(Boolean).join(' ')} `, styles)
          item.children.forEach((child, at) => {
            if (at) emit(child.type === 'list' ? '\n' : `\n${indent}  `, styles)
            else if (child.type === 'code') emit('\n', styles)
            visit(child, styles, depth + 1)
          })
        })
        return
      }
      case 'table':
        return table(node, styles)
      case 'link':
        return link(node.url, () => inline(node, styles), styles)
      case 'image':
        return link(node.url, () => emit(node.alt ?? '', styles), styles)
      case 'linkReference':
      case 'imageReference': {
        const url = definitions.get(node.identifier) ?? ''
        used.add(node.identifier)
        return link(
          url,
          () => (node.type === 'linkReference' ? inline(node, styles) : emit(node.alt ?? '', styles)),
          styles,
        )
      }
      case 'html':
        return emit(/^<br\s*\/?>$/i.test(node.value) ? '\n' : node.value, styles)
      case 'footnoteReference':
        return emit(`[${node.label ?? node.identifier}]`, styles)
      case 'footnoteDefinition':
        emit(`[${node.label ?? node.identifier}] `, styles)
        return blocks(node.children, styles, depth)
      default:
        // What is left, such as a definition no link used, is shown as written.
        return emit(source(node), styles)
    }
  }

  // Definitions come after the links that use them, so which are used is known before they are reached.
  const references = (node: Nodes) => {
    if (node.type === 'linkReference' || node.type === 'imageReference') used.add(node.identifier)
    if ('children' in node) node.children.forEach(references)
  }
  references(tree)
  blocks(tree.children, [], 0)
  return runs
}

const plainOf = (runs: Run[]) => runs.map((run) => run.text).join('')

function slice(runs: Run[], from: number, to = Infinity): Run[] {
  const part: Run[] = []
  let at = 0
  for (const run of runs) {
    const end = at + run.text.length
    if (end > from && at < to) part.push({ ...run, text: run.text.slice(Math.max(0, from - at), to - at) })
    at = end
  }
  return part
}

/** Drops blank lines at both ends and spaces at the end, keeping a first line's indentation. */
function trimRuns(runs: Run[]): Run[] {
  const text = plainOf(runs)
  const from = /^(?:[ \t]*\n)*/.exec(text)![0].length
  const to = text.trimEnd().length
  return from < to ? slice(runs, from, to) : []
}

/**
 * Where to end a part: as far as fits, moved back to a paragraph, line or word end when that keeps at least half of it.
 */
function cutAt(runs: Run[], format: ChatFormat, limit: number): number {
  const text = plainOf(runs)
  let low = 1
  let high = Math.min(text.length, limit)
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (render(slice(runs, 0, middle), format).text.length <= limit) low = middle
    else high = middle - 1
  }
  const head = text.slice(0, low + 1)
  for (const boundary of ['\n\n', '\n', ' ']) {
    const at = head.lastIndexOf(boundary)
    if (at > low / 2) return at
  }
  // Not through the middle of an emoji.
  const code = text.charCodeAt(low - 1)
  return code >= 0xd800 && code <= 0xdbff && low > 1 ? low - 1 : low
}

function render(runs: Run[], format: ChatFormat): ChatMessage {
  if (format === 'telegram') return withEntities(runs)
  if (format === 'plain') return { text: plainOf(runs) }
  return { text: marked(runs, format, 0, '', '') }
}

function withEntities(runs: Run[]): ChatMessage {
  const found = new Map<Style, { from: number; to: number }[]>()
  let at = 0
  for (const run of runs) {
    const end = at + run.text.length
    const linked = run.styles.some((style) => style.kind === 'link')
    const code = run.styles.some((style) => style.kind === 'pre' || (style.kind === 'code' && !linked))
    for (const style of run.styles) {
      // Telegram takes no other style on code, and no code inside a link.
      if (code && style.kind !== 'code' && style.kind !== 'pre' && style.kind !== 'quote') continue
      if (linked && style.kind === 'code') continue
      const spans = found.get(style) ?? []
      const last = spans.at(-1)
      if (last?.to === at) last.to = end
      else spans.push({ from: at, to: end })
      found.set(style, spans)
    }
    at = end
  }
  const entities = [...found].flatMap(([style, spans]) =>
    spans.map(({ from, to }): TextEntity => {
      const where = { offset: from, length: to - from }
      switch (style.kind) {
        case 'link':
          return { type: 'text_link', ...where, url: style.url }
        case 'pre':
          return { type: 'pre', ...where, ...(style.language ? { language: style.language } : {}) }
        case 'strike':
          return { type: 'strikethrough', ...where }
        case 'quote':
          return { type: 'blockquote', ...where }
        case 'heading':
          return { type: 'bold', ...where }
        default:
          return { type: style.kind, ...where }
      }
    }),
  )
  entities.sort((a, b) => a.offset - b.offset || b.length - a.length)
  return { text: plainOf(runs), ...(entities.length ? { entities } : {}) }
}

type Marked = 'whatsapp' | 'slack' | 'discord'

const MARKS: Record<Marked, { bold: string; italic: string; strike: string }> = {
  whatsapp: { bold: '*', italic: '_', strike: '~' },
  slack: { bold: '*', italic: '_', strike: '~' },
  discord: { bold: '**', italic: '*', strike: '~~' },
}

/** Slack reads `&`, `<` and `>` as markup (links and @channel), so nothing an agent writes pings anyone. */
const slackText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Backslashes only what Discord would read as formatting, so `file_name` and `2 * 3` stay as they are. */
const discordText = (text: string) =>
  text
    .replace(
      /\\(?=[^\w\s])|`|\*(?!(?<= \*) )|~(?=~)|(?<=~)~|\|(?=\|)|(?<=\|)\||(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])/g,
      '\\$&',
    )
    .replace(/^(#{1,3} |-# |>)/gm, '\\$1')

/** The runs as text with the app's marks, one pair around each stretch a style covers. */
function marked(runs: Run[], format: Marked, depth: number, before: string, after: string): string {
  let text = ''
  for (let start = 0; start < runs.length;) {
    const style = runs[start]!.styles[depth]
    let end = start + 1
    while (end < runs.length && runs[end]!.styles[depth] === style) end++
    const group = runs.slice(start, end)
    const previous = start ? runs[start - 1]!.text.slice(-1) : before
    const next = runs[end]?.text[0] ?? after
    start = end
    if (!style) {
      for (const run of group)
        text +=
          format === 'slack' ? slackText(run.text) : format === 'discord' && !run.raw ? discordText(run.text) : run.text
      continue
    }
    if (style.kind === 'code' || style.kind === 'pre') {
      text += codeMarks(plainOf(group), style, format)
      continue
    }
    const inner = marked(group, format, depth + 1, previous, next)
    if (style.kind === 'quote') text += inner.replace(/^/gm, '> ')
    else if (style.kind === 'heading') text += inner.replace(/^(?=.)/gm, `${'#'.repeat(style.level)} `)
    else if (style.kind === 'link') {
      text +=
        format === 'slack'
          ? `<${slackText(style.url).replace(/\|/g, '%7C')}|${inner}>`
          : `[${inner}](${style.url.replace(/\)/g, '%29').replace(/\s/g, '%20')})`
    } else {
      // These apps format one line at a time, and WhatsApp and Slack only where no letter touches the mark.
      const mark = MARKS[format][style.kind]
      const lines = inner.split('\n')
      text += lines
        .map((line, index) => {
          const [, lead, words, trail] = /^(\s*)(.*?)(\s*)$/.exec(line)!
          const touching =
            format !== 'discord' &&
            ((!index && !lead && WORD.test(previous)) || (index === lines.length - 1 && !trail && WORD.test(next)))
          return words && !touching ? `${lead}${mark}${words}${mark}${trail}` : line
        })
        .join('\n')
    }
  }
  return text
}

function codeMarks(code: string, style: Style, format: Marked): string {
  const text = format === 'slack' ? slackText(code) : code
  if (style.kind === 'pre') {
    const language = format === 'discord' ? style.language : ''
    // A fence inside the code would end the block early on Discord.
    const body = format === 'discord' ? text.replace(/```/g, '`​``') : text
    return `\`\`\`${language}\n${body}\n\`\`\``
  }
  if (!text.includes('`')) return `\`${text}\``
  return format === 'discord' ? `\`\` ${text} \`\`` : text
}
