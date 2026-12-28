import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import { remarkLineBreaks } from '@ramu/shared/chat/lineBreaks'
import remarkGfm from 'remark-gfm'

/**
 * A reply as plain HTML for the clipboard: headings, lists, tables, code and links as their own elements, with none of
 * the app's classes, so a document, mail or note it is pasted into keeps the structure in its own style.
 */
export function markdownHtml(markdown: string): string {
  return renderToStaticMarkup(<Markdown remarkPlugins={[remarkGfm, remarkLineBreaks]}>{markdown}</Markdown>)
}
