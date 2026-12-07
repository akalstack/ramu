import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ToolGroup } from '../src/views/agent/components/ToolGroup'
import { TurnSummary } from '../src/views/agent/components/TurnSummary'
import { OpenRows } from '../src/views/agent/lib/openRows'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/chat/CommandOutput', () => ({ CommandOutput: () => null }))
vi.mock('../src/workspace/workspace', () => ({ useOptionalWorkspace: () => null }))
vi.mock('../src/chat/AgentContentView', () => ({ AgentContentView: () => null, AgentRead: () => null }))
vi.mock('../src/views/agent/components/RamuToolBody', () => ({ RamuToolBody: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({ ThinkingRow: () => null }))
vi.mock('../src/views/agent/components/ShadowPre', () => ({ ShadowPre: () => null }))

const read = { kind: 'tool-use' as const, toolUseId: 'read', name: 'Read', summary: 'file.ts' }
const edit = { kind: 'tool-use' as const, toolUseId: 'edit', name: 'Edit', summary: 'file.ts' }
const within = (memory: Map<string, boolean>, child: ReactNode) =>
  renderToStaticMarkup(createElement(OpenRows.Provider, { value: memory }, child))
const group = createElement(ToolGroup, { tools: [read, edit], results: new Map(), cwd: '', active: false })

// The list draws a row again, or drops it and brings it back, while the agent works; a row the reader opened stays open.
it('opens a tool group the reader left open when it is drawn again', () => {
  expect(within(new Map(), group)).not.toContain('aria-expanded="true"')
  const html = within(new Map([['tools:read', true]]), group)
  expect(html).toContain('aria-expanded="true"')
  expect(html).toContain('data-tool-use-id="edit"')
})

it('opens one call in a group the reader left open', () => {
  const html = within(
    new Map([
      ['tools:read', true],
      ['tool:edit', true],
    ]),
    group,
  )
  expect(html.match(/aria-expanded="true"/g)).toHaveLength(2)
})

it('opens a folded turn the reader left open', () => {
  const summary = (memory: Map<string, boolean>) =>
    within(
      memory,
      createElement(TurnSummary, { label: 'Worked for 5s', memoryKey: 'summary:seq:4', children: 'steps' }),
    )
  expect(summary(new Map())).toContain('aria-expanded="false"')
  expect(summary(new Map([['summary:seq:4', true]]))).toContain('aria-expanded="true"')
})
