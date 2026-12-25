import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ToolResult } from '../src/views/agent/types'
import { ToolGroup } from '../src/views/agent/components/ToolGroup'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/chat/CommandOutput', () => ({ CommandOutput: () => null }))
// A tool row reads the thread's waiting commands from the workspace, which needs the desktop bridge.
vi.mock('../src/workspace/workspace', () => ({ useHostTask: () => undefined }))
vi.mock('../src/chat/AgentContentView', () => ({ AgentContentView: () => null, AgentRead: () => null }))
vi.mock('../src/views/agent/components/RamuToolBody', () => ({ RamuToolBody: () => null }))
vi.mock('../src/views/agent/components/NoteRow', () => ({ NoteRow: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({ ThinkingRow: () => null }))
vi.mock('../src/chat/ToolText', () => ({ ToolAsked: () => null, ToolPrinted: () => null, ToolSays: () => null }))
// What the headline is asked to animate, which the real component turns into a pulse.
vi.mock('../src/chat/ActivityText', () => ({
  ActivityText: (props: { active: boolean; immediate?: boolean; className?: string; children: ReactNode }) =>
    createElement(
      'span',
      { 'data-pulse': String(props.active), 'data-immediate': String(!!props.immediate), className: props.className },
      props.children,
    ),
}))

const read = { kind: 'tool-use' as const, toolUseId: 'read', name: 'Read', summary: 'a.ts' }
const grep = { kind: 'tool-use' as const, toolUseId: 'grep', name: 'Grep', summary: 'todo' }
const done = (id: string): [string, ToolResult] => [
  id,
  { kind: 'tool-result', toolUseId: id, summary: 'ok', isError: false },
]
const headline = (results: Map<string, ToolResult>, live = true) => {
  const html = renderToStaticMarkup(
    createElement(ToolGroup, { tools: [read, grep], results, cwd: '', active: live, live }),
  )
  const found = /data-pulse="(true|false)" data-immediate="(true|false)" class="tool-group-label/.exec(html)
  return { pulses: found?.[1], immediate: found?.[2] }
}

it('the live group pulses through its calls and the gap between them, taking over at once from a lone row', () => {
  for (const results of [new Map([done('read')]), new Map([done('read'), done('grep')])])
    expect(headline(results)).toEqual({ pulses: 'true', immediate: 'true' })
})

it('a settled group is still', () => {
  expect(headline(new Map([done('read'), done('grep')]), false)).toEqual({ pulses: 'false', immediate: 'false' })
})
