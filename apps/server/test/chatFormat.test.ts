import { describe, expect, it } from 'vitest'
import { chatMessages, type ChatFormat } from '../src/connectors/channels/format'

const text = (markdown: string, format: ChatFormat) =>
  chatMessages(markdown, format, 4000)
    .map((message) => message.text)
    .join('\n')

describe('chat app formatting', () => {
  it.each(['whatsapp', 'slack', 'discord', 'telegram'] as const)(
    'keeps literal marks in file names, sums and code for %s',
    (format) => {
      const markdown = 'Run `a **b** _c_` on my_file_name, 2 * 3 = 6'
      const code = format === 'telegram' ? 'a **b** _c_' : '`a **b** _c_`'
      expect(text(markdown, format)).toBe(`Run ${code} on my_file_name, 2 * 3 = 6`)
    },
  )

  it('reads arithmetic and dunder names as text', () => {
    expect(text('2*3*4 and x**2 + y**2 in __init__', 'whatsapp')).toBe('2*3*4 and x**2 + y**2 in __init__')
  })

  it('writes headings, nested and numbered lists, task lists, quotes and rules', () => {
    const markdown = '# Plan\n\n1. One\n   - Two\n2. Three\n\n- [ ] open\n- [x] shut\n\n> said\n> twice\n\n---'
    expect(text(markdown, 'whatsapp')).toBe(
      '*Plan*\n\n1. One\n  ◦ Two\n2. Three\n\n☐ open\n☑ shut\n\n> said\n> twice\n\n———',
    )
    expect(text('## Plan\n\n- One', 'discord')).toBe('## Plan\n\n- One')
    expect(text('- One', 'slack')).toBe('• One')
  })

  it('writes links with their address, images by their words and host files without their path', () => {
    const markdown =
      '[docs](https://ramu.test/a_b) https://ramu.test ![chart](https://ramu.test/c.png) [http.ts:42](/Users/a/http.ts:42)'
    expect(text(markdown, 'whatsapp')).toBe(
      'docs (https://ramu.test/a_b) https://ramu.test chart (https://ramu.test/c.png) http.ts:42',
    )
    expect(text('[docs](https://ramu.test/a_b)', 'discord')).toBe('[docs](https://ramu.test/a_b)')
    // Telegram takes no link to a host without a dot.
    expect(chatMessages('[app](http://localhost:3000)', 'telegram', 100)).toEqual([
      { text: 'app (http://localhost:3000)' },
    ])
  })

  it('writes a wide table as one short block per row', () => {
    expect(text('| Issue | Time | Note |\n|---|---|---|\n| DEV-1 | 1h | a |\n| DEV-2 | 2h | |', 'whatsapp')).toBe(
      '*DEV-1*\nTime: 1h\nNote: a\n\n*DEV-2*\nTime: 2h',
    )
  })

  it('closes a code block in one part and opens it again in the next', () => {
    const markdown = '```sh\n' + 'echo line\n'.repeat(20) + '```'
    for (const format of ['whatsapp', 'slack', 'discord'] as const) {
      const parts = chatMessages(markdown, format, 80)
      expect(parts.length).toBeGreaterThan(1)
      for (const part of parts) {
        expect(part.text.length).toBeLessThanOrEqual(80)
        expect(part.text).toMatch(/^```(sh)?\n[\s\S]*\n```$/)
      }
    }
    for (const part of chatMessages(markdown, 'telegram', 80))
      expect(part.entities).toEqual([{ type: 'pre', offset: 0, length: part.text.length, language: 'sh' }])
  })

  it('closes a bold stretch in one part and opens it again in the next', () => {
    expect(chatMessages(`**${'word '.repeat(10).trim()}**`, 'whatsapp', 22).map((part) => part.text)).toEqual([
      '*word word word word*',
      '*word word word word*',
      '*word word*',
    ])
  })

  it('leaves no mark where a letter touches it, which the app would show', () => {
    expect(text('**API**nya siap', 'whatsapp')).toBe('APInya siap')
  })
})
