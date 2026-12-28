// A message or a table as plain words, for the Select text sheet and for copying a table as CSV. Pure, so it is
// unit-tested in Node.
import { parseBlocks, type Block } from './markdown'

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#10': '\n', '#39': "'" }
/** What stays as it is written (inline code, an escaped character), then a picture, a link, a bare link and a line break. */
const PIECE =
  /(`+)([^`\n]|[^`\n][^\n]*?[^`\n])\1(?!`)|\\([\\`*_{}[\]()#+\-.!|<>~$=])|!\[([^\]\n]*)\]\([^)\n]*\)|\[((?:\\.|[^\\\]\n])+)\]\([^)\s]*(?:\s+"[^"\n]*")?\)|<(https?:\/\/[^>\s]+)>|<br\s*\/?>|&(#?\w+);/gi
const MARKS = [
  /\*\*(?=\S)([^\n]*?\S)\*\*/g,
  /(?<![\w_])__(?=\S)([^\n]*?\S)__(?![\w_])/g,
  /~~(?=\S)([^\n]*?\S)~~/g,
  /(?<![\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\*)/g,
  /(?<![\w_])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w_])/g,
]

/** A line's words without its Markdown marks: a link keeps its words, inline code and escaped characters stay whole. */
function plainInline(text: string): string {
  // Words that must not be read as marks wait under a character no message holds, and come back at the end.
  const held: string[] = []
  const hold = (value: string) => `\uE000${held.push(value) - 1}\uE001`
  let words = text.replace(PIECE, (whole, ...[, code, escaped, picture, link, address, entity]: string[]) => {
    if (code !== undefined) return hold(code)
    if (escaped !== undefined) return hold(escaped)
    if (picture !== undefined) return hold(picture)
    if (link !== undefined) return plainInline(link)
    if (address !== undefined) return hold(address)
    if (entity !== undefined) return ENTITIES[entity.toLowerCase()] ?? whole
    return '\n'
  })
  for (const mark of MARKS) words = words.replace(mark, '$1')
  return words.replace(/\uE000(\d+)\uE001/g, (_, index: string) => held[Number(index)]!)
}

const oneLine = (cell: string) => plainInline(cell).replace(/\s*\n\s*/g, ' ')

function blockText(block: Block): string {
  switch (block.kind) {
    case 'code':
      return block.source
    case 'rule':
      return '———'
    case 'image':
      return block.alt || block.src
    case 'quote':
      return messageText(block.text)
    case 'table':
      return [block.head, ...block.rows].map((row) => row.map(oneLine).join('\t')).join('\n')
    case 'list':
      return block.items
        .map((item) => {
          const mark = item.task ? (item.done ? '[x]' : '[ ]') : item.ordered ? item.marker : '•'
          return `${'  '.repeat(item.depth)}${mark} ${plainInline(item.text)}`
        })
        .join('\n')
    default:
      return plainInline(block.text)
  }
}

/** A whole message as one plain text: list numbers and code as written, a table's cells apart by tabs, links as their words. */
export function messageText(markdown: string): string {
  return parseBlocks(markdown).map(blockText).join('\n\n')
}

/** The first table in `markdown` as CSV, in the form spreadsheets read (RFC 4180); empty when there is none. */
export function tableCsv(markdown: string): string {
  const table = parseBlocks(markdown).find((block) => block.kind === 'table')
  if (!table) return ''
  const field = (cell: string) => {
    const words = plainInline(cell)
    return /[",\r\n]/.test(words) ? `"${words.replaceAll('"', '""')}"` : words
  }
  return [table.head, ...table.rows]
    .map((row) => table.head.map((_, column) => field(row[column] ?? '')).join(','))
    .join('\r\n')
}
