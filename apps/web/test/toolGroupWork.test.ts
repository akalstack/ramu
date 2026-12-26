import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { OpenMemory } from '@ramu/shared/chat/openFolds'
import type { ToolResult, ToolUse } from '../src/views/agent/types'
import { mountFake } from './fakeDom'

// Every call row draws its tool's icon, and every opened edit builds its diff (named by its file): counted per call.
const state = vi.hoisted(() => ({ icons: [] as string[], diffs: [] as string[] }))
vi.mock('../src/views/agent/components/ToolIcon', () => ({
  ToolIcon: ({ tool }: { tool: { toolUseId: string } }) => {
    state.icons.push(tool.toolUseId)
    return null
  },
  WorkRowIcon: () => null,
}))
vi.mock('@ramu/shared/chat/fileTools', async (original) => {
  const actual = await original<typeof import('@ramu/shared/chat/fileTools')>()
  return {
    ...actual,
    fileToolDiffs: (...args: Parameters<typeof actual.fileToolDiffs>) => {
      state.diffs.push(args[0].summary)
      return actual.fileToolDiffs(...args)
    },
  }
})
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text, formatCount: String }))
vi.mock('../src/chat/CommandOutput', () => ({ CommandOutput: () => null }))
vi.mock('../src/workspace/workspace', () => ({ useHostTask: () => undefined }))
vi.mock('../src/chat/AgentContentView', () => ({ AgentContentView: () => null, AgentRead: () => null }))
vi.mock('../src/views/agent/components/RamuToolBody', () => ({ RamuToolBody: () => null }))
vi.mock('../src/views/agent/components/NoteRow', () => ({ NoteRow: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({ ThinkingRow: () => null }))
vi.mock('../src/chat/ToolText', () => ({ ToolAsked: () => null, ToolPrinted: () => null, ToolSays: () => null }))
vi.mock('../src/views/agent/hooks/useScrollFade', () => ({ useScrollFade: () => ({ current: null }) }))

const { ToolGroup } = await import('../src/views/agent/components/ToolGroup')
const { OpenRows } = await import('../src/views/agent/lib/openRows')

const edits: ToolUse[] = Array.from({ length: 30 }, (_, index) => ({
  kind: 'tool-use',
  toolUseId: `e${index}`,
  name: 'Edit',
  summary: `file${index}.ts`,
  input: JSON.stringify({ file_path: `/p/file${index}.ts`, old_string: 'a', new_string: 'b' }),
}))
const done = (tool: ToolUse): ToolResult => ({
  kind: 'tool-result',
  toolUseId: tool.toolUseId,
  isError: false,
  summary: 'ok',
})
const within = (memory: OpenMemory, child: ReactNode) => createElement(OpenRows.Provider, { value: memory }, child)
const group = (results: Map<string, ToolResult>) =>
  createElement(ToolGroup, { tools: edits, results, cwd: '/p', active: false })

afterEach(() => {
  state.icons = []
  state.diffs = []
})

it('builds a group’s rows only once it is opened, and a call’s diff only once that call is', () => {
  const results = new Map(edits.map((tool) => [tool.toolUseId, done(tool)]))
  // Closed: the headline alone, one icon and no row.
  renderToStaticMarkup(within(new OpenMemory(), group(results)))
  expect(state.icons).toHaveLength(1)
  expect(state.diffs).toEqual([])

  // Opened: every call's row, and the diff of the one call opened in it.
  state.icons = []
  renderToStaticMarkup(
    within(
      new OpenMemory([
        ['tools:e0', true],
        ['tool:e3', true],
      ]),
      group(results),
    ),
  )
  expect(state.icons).toHaveLength(1 + edits.length)
  expect(state.diffs).toEqual(['file3.ts'])
})

it('is not drawn again when a call in another group finishes', () => {
  const dom = mountFake()
  const results = new Map(edits.map((tool) => [tool.toolUseId, done(tool)]))
  const memory = new OpenMemory()
  dom.render(within(memory, group(results)))
  state.icons = []
  // The thread's results grow with a call this group does not hold: the same map entries for its own calls.
  dom.render(within(memory, group(new Map([...results, ['other', { ...done(edits[0]!), toolUseId: 'other' }]]))))
  expect(state.icons).toEqual([])
  // One of its own calls failing draws it again.
  const failed = new Map(results).set('e5', { ...done(edits[5]!), isError: true })
  dom.render(within(memory, group(failed)))
  expect(state.icons).toHaveLength(1)
  dom.unmount()
})

it('draws only the new row when a live group gains a call', () => {
  const dom = mountFake()
  const memory = new OpenMemory([['tools:e0', true]])
  const live = (tools: ToolUse[], results: Map<string, ToolResult>) =>
    createElement(ToolGroup, { tools, results, cwd: '/p', active: true, live: true })
  const first = edits.slice(0, 10)
  const results = new Map(first.map((tool) => [tool.toolUseId, done(tool)]))
  dom.render(within(memory, live(first, results)))
  state.icons = []
  // The next call arrives: a new tools array and a new results map, the earlier calls' entries unchanged.
  const next = edits.slice(0, 11)
  dom.render(within(memory, live(next, new Map([...results, ['e10', done(edits[10]!)]]))))
  // The headline names the newest call and the new row draws; the ten earlier rows do not draw again.
  expect(state.icons.filter((id) => id !== 'e10')).toEqual([])
  expect(state.icons).toContain('e10')
  dom.unmount()
})
