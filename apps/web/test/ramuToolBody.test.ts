import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { RamuToolRow } from '@ramu/shared/chat/ramuTools'
import type { ToolResult, ToolUse } from '../src/views/agent/types'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/views/agent/hooks/useScrollFade', () => ({ useScrollFade: () => ({ current: null }) }))

import { RamuToolBody } from '../src/views/agent/components/RamuToolBody'

const baseTool: ToolUse = {
  kind: 'tool-use',
  toolUseId: 'call-1',
  name: 'mcp_ramu_tool_invoke',
  summary: 'Recalled earlier messages',
  input: '{"name":"session_recall","arguments":{"sessionId":"abc"}}',
}

const render = (row: RamuToolRow, result?: ToolResult, running = false, tool: ToolUse = baseTool) =>
  renderToStaticMarkup(createElement(RamuToolBody, { row, tool, result, running }))

it('shows what it was given and what came back, named for a screen reader without headings', () => {
  const html = render(
    { icon: 'book', running: 'Recalling…', done: 'Recalled earlier messages', facts: [] },
    { kind: 'tool-result', toolUseId: 'call-1', summary: 'Found 3 matching turns', isError: false },
  )
  expect(html).not.toContain('<details')
  expect(html).not.toContain('Details')
  expect(html).toContain('aria-label="Input"')
  expect(html).toContain('aria-label="Output"')
  expect(html).not.toMatch(/>(Input|Output)</)
  expect(html).toContain('>Session id</dt>')
  expect(html).not.toContain('tool_invoke')
  expect(html).toContain('Found 3 matching turns')
})

it('unwraps double-wrapped call_mcp_tool + tool_invoke input on read', () => {
  const html = render(
    {
      icon: 'wrench',
      running: 'Opening test device',
      done: 'Opened test device',
      subject: 'ios',
      facts: [{ label: 'Platform', value: 'ios' }],
    },
    { kind: 'tool-result', toolUseId: 'call-2', summary: '{"opened":true}', isError: false },
    false,
    {
      kind: 'tool-use',
      toolUseId: 'call-2',
      name: 'call_mcp_tool',
      title: 'MCP Tool tool_invoke',
      toolKind: 'execute',
      summary: '',
      input: JSON.stringify({
        Arguments: {
          arguments: { platform: 'ios', reason: 'Verify scroll behavior' },
          name: 'test_device_open',
        },
        ServerName: 'ramu',
        ToolName: 'tool_invoke',
      }),
    },
  )
  expect(html).toContain('Verify scroll behavior')
  expect(html).not.toContain('ServerName')
  expect(html).not.toContain('tool_invoke')
})

it('shows facts above what came back without duplicating failed output', () => {
  const html = render(
    {
      icon: 'wrench',
      running: 'Suggesting tool…',
      done: 'Suggested tool',
      facts: [{ label: 'Why', value: 'Need Jira issues' }],
    },
    { kind: 'tool-result', toolUseId: 'call-1', summary: 'Unknown server id', isError: true },
  )
  expect(html).not.toContain('<details')
  expect(html).toContain('Need Jira issues')
  expect(html).not.toContain('text-bad')
  expect(html.split('Unknown server id').length - 1).toBe(1)
})

it('formats shell commands, and says Running… only when there is nothing else to show', () => {
  const html = render({ icon: 'terminal', running: 'Running…', done: 'Ran command', facts: [] }, undefined, true, {
    ...baseTool,
    input: '{"command":"pnpm test","description":"Run suite"}',
  })
  expect(html).toContain('pnpm test')
  expect(html).not.toContain('Run suite')
  expect(html).not.toContain('Running…')
  const bare = render({ icon: 'terminal', running: 'Running…', done: 'Ran command', facts: [] }, undefined, true, {
    ...baseTool,
    input: undefined,
  })
  expect(bare).toContain('Running…')
})
