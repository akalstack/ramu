import { stripMemoryMarks } from '@ramu/shared/chat/memoryUse'

/** How much of a reply a thread row keeps: enough for two lines at large text. */
const PREVIEW_CHARS = 160

/**
 * The opening of an agent's reply as one plain line, for a thread row: code blocks, tables and Markdown marks are left
 * out and links keep their text, so the row reads like the reply's first sentences. Empty when nothing readable is left.
 */
export function replyPreview(text: string, chars = PREVIEW_CHARS): string {
  // Inline code is set aside while marks and tags go: `<id>` or `__init__` in backticks are words, not Markdown.
  const code: string[] = []
  const plain = stripMemoryMarks(text)
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`([^`\n]+)`/g, (_, inner: string) => `\u0000${code.push(inner) - 1}\u0000`)
    .replace(/^\s*\|.*\|\s*$/gm, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>\n]+>/g, ' ')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\s)[*_](\S[^*_\n]*?)[*_](?=\s|[.,;:!?]|$)/g, '$1$2')
    .replace(/\u0000(\d+)\u0000/g, (_, index: string) => code[Number(index)] ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (plain.length <= chars) return plain
  const cut = plain.slice(0, chars)
  const space = cut.lastIndexOf(' ')
  return `${(space > chars / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`
}
