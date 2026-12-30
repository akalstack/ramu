import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { describe, expect, it, vi } from 'vitest'

// The code frame pulls in Monaco, which needs a browser; the markdown map only spreads it in.
vi.mock('../src/chat/ChatCodeBlock', () => ({ chatCodeComponents: {} }))
vi.mock('../src/ipc', () => ({ copyText: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
const { chatMarkdownComponents } = await import('../src/chat/ChatMarkdown')

const render = (markdown: string) =>
  renderToStaticMarkup(
    createElement(Markdown, { remarkPlugins: [remarkGfm], components: chatMarkdownComponents }, markdown),
  )

describe('chatMarkdownComponents', () => {
  it('draws tables with the shadcn table parts and keeps column alignment', () => {
    const html = render('| Name | Count |\n| --- | ---: |\n| a | 1 |')
    expect(html).toContain('data-slot="table"')
    expect(html).toContain('data-slot="table-head"')
    expect(html).toContain('data-slot="table-cell"')
    expect(html).toContain('text-align:right')

    // Copy sits over the top-right corner, so the header's last cell keeps room for it.
    expect(html).toContain('thead_th:last-child]:pr-10')
  })

  it('draws task lists with disabled shadcn checkboxes, leaving list and quote looks to the reading frame', () => {
    const html = render('- [x] done\n- [ ] todo')
    expect(html.match(/data-slot="checkbox"/g)).toHaveLength(2)
    expect(html).toContain('class="contains-task-list"')
    expect(render('- one\n- two')).toBe('<ul>\n<li>one</li>\n<li>two</li>\n</ul>')
    expect(render('> quoted')).toBe('<blockquote>\n<p>quoted</p>\n</blockquote>')
  })

  it('draws no header when every heading is empty, and keeps one that holds a word or a picture', () => {
    const blank = render('| | |\n| --- | --- |\n| a | 1 |')
    expect(blank).not.toContain('<thead')
    expect(blank).toContain('data-slot="table-cell"')
    for (const heading of ['Name', '![Logo](https://example.com/a.png)'])
      expect(render(`| ${heading} | |\n| --- | --- |\n| a | 1 |`)).toContain('<thead')
  })

  it('draws rules as separators', () => {
    expect(render('a\n\n---\n\nb')).toContain('data-slot="separator"')
  })

  it('asks for room for a sentence in a cell, and lets only a word too long for a column break', () => {
    const html = render(
      `| # | What | Commit |\n| --- | --- | --- |\n| 1 | A longer explanation of what changed | \`${'a1b2c3d4'.repeat(5)}\` |`,
    )
    expect([...html.matchAll(/<t[hd] [^>]*?(?:data-holds="([\w-]+)")?[^>]*>/g)]).toHaveLength(6)
    expect(html.match(/data-holds="sentence"/g)).toHaveLength(1)
    expect(html.match(/data-holds="long-word"/g)).toHaveLength(1)
  })
})
