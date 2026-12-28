interface MarkdownNode {
  type: string
  value?: unknown
  children?: MarkdownNode[]
  data?: Record<string, unknown>
}

const LINE_BREAK = /^<br\s*\/?>$/i
const lineBreak = (): MarkdownNode => ({ type: 'lineBreak', data: { hName: 'br' }, children: [] })

/**
 * Draws `<br>` as the line break it is, the only one a table cell can hold. No other HTML is let through, and one in
 * code is text there, so it stays as written.
 */
export function remarkLineBreaks() {
  const visit = (node: MarkdownNode, inline: boolean) => {
    if (!node.children) return
    node.children = node.children.map((child) => {
      const within = inline || ['paragraph', 'heading', 'tableCell'].includes(child.type)
      if (child.type !== 'html' || typeof child.value !== 'string' || !LINE_BREAK.test(child.value.trim())) {
        visit(child, within)
        return child
      }
      return inline ? lineBreak() : { type: 'paragraph', children: [lineBreak()] }
    })
  }
  return (tree: unknown) => visit(tree as MarkdownNode, false)
}

/** The same for text drawn without a Markdown parser: each `<br>` outside inline code becomes a new line. */
export const breakLines = (text: string): string =>
  text.replace(/(`+)[^`\n]+?\1(?!`)|[ \t]*<br\s*\/?>[ \t]*/gi, (whole, ticks: string | undefined) =>
    ticks === undefined ? '\n' : whole,
  )
