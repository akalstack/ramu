import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { leaveOutWork, type EarlierWork as Marker, type Row } from '@ramu/shared/chat/earlierWork'
import type { AgentEvent } from '@ramu/shared/types'
import type { ToolResult, ToolUse } from '../src/views/agent/types'
import { ToolGroup } from '../src/views/agent/components/ToolGroup'
import { EarlierWork } from '../src/views/agent/components/EarlierWork'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values?: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? `{${key}}`)),
}))
vi.mock('../src/workspace/workspace', () => ({ useHostTask: () => undefined }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: () => new Promise(() => {}) }) }))
vi.mock('../src/chat/AgentContentView', () => ({ AgentContentView: () => null, AgentRead: () => null }))
vi.mock('../src/chat/MarkdownText', () => ({ MarkdownText: () => null }))
vi.mock('../src/views/agent/components/RamuToolBody', () => ({ RamuToolBody: () => null }))

const cwd = '/repo'
const events: AgentEvent[] = [
  { kind: 'user', text: 'Go' },
  { kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'pnpm test', toolKind: 'execute' },
  { kind: 'tool-result', toolUseId: 'a', summary: 'ok', isError: false },
  { kind: 'thinking', text: 'Now the files' },
  {
    kind: 'tool-use',
    toolUseId: 'b',
    name: 'Read',
    summary: '/repo/src/a.ts',
    input: '{"file_path":"/repo/src/a.ts"}',
  },
  { kind: 'tool-result', toolUseId: 'b', summary: 'ok', isError: false },
  {
    kind: 'tool-use',
    toolUseId: 'c',
    name: 'Read',
    summary: '/repo/src/b.ts',
    input: '{"file_path":"/repo/src/b.ts"}',
  },
  { kind: 'tool-result', toolUseId: 'c', summary: 'ok', isError: false },
  {
    kind: 'tool-use',
    toolUseId: 'd',
    name: 'Edit',
    summary: '/repo/src/b.ts',
    input: '{"file_path":"/repo/src/b.ts"}',
  },
  { kind: 'tool-result', toolUseId: 'd', summary: 'ok', isError: false },
  { kind: 'text', text: 'Done' },
]
const rows: Row[] = events.map((event, index) => ({ seq: index + 1, event }))

/** The row a closed disclosure shows: its trigger, which is all a folded group draws. */
const trigger = (html: string) => /<button[\s\S]*?<\/button>/.exec(html)?.[0]

const markerOf = (shown: Row[]) => shown.find((row) => row.event.kind === 'earlier-work')!.event as Marker

it('draws folded earlier work exactly as the folded group of the same calls', () => {
  const marker = markerOf(leaveOutWork(rows, rows.length, new Set()))
  const tools = events.filter((event): event is ToolUse => event.kind === 'tool-use')
  const results = new Map(
    events.flatMap((event) => (event.kind === 'tool-result' ? [[event.toolUseId, event as ToolResult] as const] : [])),
  )
  const group = renderToStaticMarkup(
    createElement(ToolGroup, {
      tools,
      entries: [tools[0]!, events[3] as Extract<AgentEvent, { kind: 'thinking' }>, ...tools.slice(1)],
      results,
      cwd,
      active: false,
    }),
  )
  const folded = renderToStaticMarkup(createElement(EarlierWork, { event: marker, sessionId: 's', cwd }))
  expect(trigger(group)).toContain('Ran pnpm test, Read 2 files, Edited b.ts')
  expect(trigger(folded)).toBe(trigger(group))
})

it('draws earlier thoughts alone as a closed thought', () => {
  const thoughts: Row[] = [
    { seq: 1, event: { kind: 'user', text: 'Go' } },
    { seq: 2, event: { kind: 'thinking', text: 'Weigh the options first. Then act.' } },
    { seq: 3, event: { kind: 'text', text: 'Done' } },
  ]
  const html = renderToStaticMarkup(
    createElement(EarlierWork, { event: markerOf(leaveOutWork(thoughts, 3, new Set())), sessionId: 's', cwd }),
  )
  expect(trigger(html)).toContain('Thought · Weigh the options first.')
  expect(html).toContain('lucide-lightbulb')
})
