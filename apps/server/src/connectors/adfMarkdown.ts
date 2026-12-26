// Jira keeps descriptions and comments as Atlassian Document Format, a tree of typed nodes. Ramu shows every tracker's
// text as Markdown, so this writes the tree as the Markdown that reads the same.

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const string = (value: unknown) => (typeof value === 'string' ? value : '')
const children = (node: Record<string, unknown>) => (Array.isArray(node.content) ? node.content.map(record) : [])

/** Text that Markdown would read as markup or HTML, kept as the characters the person typed. */
const literal = (text: string) => text.replace(/[\\`*_[\]<>|~]/g, '\\$&')

/** A run of text as a code span, fenced by more backticks than it holds. */
function codeSpan(text: string): string {
  const fence = '`'.repeat(Math.max(0, ...[...text.matchAll(/`+/g)].map((run) => run[0].length)) + 1)
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : ''
  return `${fence}${pad}${text}${pad}${fence}`
}

const link = (label: string, href: string) => (/^(https?:|mailto:)/i.test(href) ? `[${label}](<${href}>)` : label)

function marked(node: Record<string, unknown>): string {
  const text = string(node.text)
  const marks = (Array.isArray(node.marks) ? node.marks : []).map(record)
  const has = (type: string) => marks.some((mark) => mark.type === type)
  // Markdown only reads emphasis that hugs its words, so the spaces around them stay outside.
  const [, before, words, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!
  if (!words) return text
  let out = has('code') ? codeSpan(words) : literal(words)
  if (has('strong')) out = `**${out}**`
  if (has('em')) out = `*${out}*`
  if (has('strike')) out = `~~${out}~~`
  const target = marks.find((mark) => mark.type === 'link')
  if (target) out = link(out, string(record(target.attrs).href))
  return `${before}${out}${after}`
}

function inline(node: Record<string, unknown>): string {
  const attrs = record(node.attrs)
  switch (node.type) {
    case 'text':
      return marked(node)
    case 'hardBreak':
      return '  \n'
    case 'mention':
      return literal(string(attrs.text) || '@')
    case 'emoji':
      return string(attrs.text) || string(attrs.shortName)
    case 'status':
      return codeSpan(string(attrs.text))
    case 'date': {
      const at = new Date(Number(attrs.timestamp))
      return Number.isNaN(at.getTime()) ? '' : at.toISOString().slice(0, 10)
    }
    case 'inlineCard':
      return link(literal(string(attrs.url)), string(attrs.url))
    default:
      return children(node).map(inline).join('')
  }
}

const indented = (text: string, by: string) => text.replace(/\n(?=[^\n])/g, `\n${by}`)

/** List items under their marks, each one's further blocks indented to stay in it. */
const list = (node: Record<string, unknown>, mark: (item: Record<string, unknown>, index: number) => string) =>
  children(node)
    .map((item, index) => {
      const lead = mark(item, index)
      const own = item.type === 'taskItem' ? children(item).map(inline).join('') : blocks(children(item), '\n')
      return `${lead}${indented(own, ' '.repeat(lead.startsWith('- ') ? 2 : lead.length))}`
    })
    .join('\n')

function table(node: Record<string, unknown>): string {
  const rows = children(node).map((row) =>
    children(row).map((cell) =>
      blocks(children(cell), '\n')
        .trim()
        .replace(/\s*\n\s*/g, '<br>'),
    ),
  )
  const width = Math.max(0, ...rows.map((row) => row.length))
  if (!width) return ''
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, at) => cells[at] ?? '').join(' | ')} |`
  // Markdown tables always have a heading row; a table without one gets an empty one rather than losing its first row.
  const headed = children(children(node)[0] ?? {}).every((cell) => cell.type === 'tableHeader')
  const [head, body] = headed ? [rows[0]!, rows.slice(1)] : [[], rows]
  return [line(head), `|${' --- |'.repeat(width)}`, ...body.map(line)].join('\n')
}

function block(node: Record<string, unknown>): string {
  const attrs = record(node.attrs)
  switch (node.type) {
    case 'heading':
      return `${'#'.repeat(Math.min(6, Math.max(1, Number(attrs.level) || 1)))} ${children(node).map(inline).join('')}`
    case 'bulletList':
      return list(node, () => '- ')
    case 'orderedList':
      return list(node, (_, index) => `${(Number(attrs.order) || 1) + index}. `)
    case 'taskList':
      return list(node, (item) => (record(item.attrs).state === 'DONE' ? '- [x] ' : '- [ ] '))
    case 'codeBlock': {
      const code = children(node)
        .map((child) => string(child.text))
        .join('')
      const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((run) => run[0].length + 1)))
      return `${fence}${string(attrs.language).replace(/[^\w+#.-]/g, '')}\n${code}\n${fence}`
    }
    case 'blockquote':
    case 'panel':
      return blocks(children(node)).replace(/^/gm, '> ')
    case 'expand':
    case 'nestedExpand':
      return [string(attrs.title) && `**${literal(string(attrs.title))}**`, blocks(children(node))]
        .filter(Boolean)
        .join('\n\n')
    case 'rule':
      return '---'
    case 'table':
      return table(node)
    case 'media':
      return literal(string(attrs.alt))
    case 'blockCard':
    case 'embedCard':
      return link(literal(string(attrs.url)), string(attrs.url))
    case 'paragraph':
      // A line that starts like a heading, list or quote is a sentence here, not one of those.
      return children(node)
        .map(inline)
        .join('')
        .trim()
        .replace(/^(#{1,6}|[-+])(?=\s)/gm, '\\$1')
        .replace(/^(\d+)([.)])(?=\s)/gm, '$1\\$2')
    default:
      return node.type === 'text' ? inline(node) : blocks(children(node))
  }
}

const blocks = (nodes: readonly Record<string, unknown>[], gap = '\n\n'): string =>
  nodes.map(block).filter(Boolean).join(gap)

/** An Atlassian Document Format value as Markdown; text a Jira server already sent as text stays as it is. */
export const adfMarkdown = (value: unknown): string => (typeof value === 'string' ? value : block(record(value)).trim())
