import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ToolResult } from '../src/views/agent/types'
import { ToolGroup } from '../src/views/agent/components/ToolGroup'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/chat/CommandOutput', () => ({ CommandOutput: () => null }))
// A tool row reads the thread's waiting commands from the workspace, which needs the desktop bridge.
vi.mock('../src/workspace/workspace', () => ({ useOptionalWorkspace: () => null }))
vi.mock('../src/chat/AgentContentView', () => ({ AgentContentView: () => null, AgentRead: () => null }))
vi.mock('../src/views/agent/components/RamuToolBody', () => ({ RamuToolBody: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({ ThinkingRow: () => null }))
vi.mock('../src/views/agent/components/ShadowPre', () => ({ ShadowPre: () => null }))
// What the headline is asked to animate, which the real component turns into a pulse after a short delay.
vi.mock('../src/chat/ActivityText', () => ({
  ActivityText: ({ active, className, children }: { active: boolean; className?: string; children: ReactNode }) =>
    createElement('span', { 'data-pulse': String(active), className }, children),
}))

const read = { kind: 'tool-use' as const, toolUseId: 'read', name: 'Read', summary: 'a.ts' }
const grep = { kind: 'tool-use' as const, toolUseId: 'grep', name: 'Grep', summary: 'todo' }
const done = (id: string): [string, ToolResult] => [
  id,
  { kind: 'tool-result', toolUseId: id, summary: 'ok', isError: false },
]
const headlinePulses = (results: Map<string, ToolResult>) => {
  const html = renderToStaticMarkup(
    createElement(ToolGroup, { tools: [read, grep], results, cwd: '', active: true, live: true }),
  )
  return /data-pulse="(true|false)" class="tool-group-label/.exec(html)?.[1]
}

it('the live group pulses only while a call runs, stopping as soon as its calls finish', () => {
  expect(headlinePulses(new Map([done('read')]))).toBe('true')
  // A quick call that already ended does not start pulsing while the group waits for the agent's next step.
  expect(headlinePulses(new Map([done('read'), done('grep')]))).toBe('false')
})
