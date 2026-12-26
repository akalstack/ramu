import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { OpenMemory } from '@ramu/shared/chat/openFolds'
import type { ToolResult, ToolUse } from '../src/views/agent/types'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text, formatCount: String }))
vi.mock('../src/workspace/workspace', () => ({ useHostTask: () => undefined }))
vi.mock('../src/chat/CommandOutput', () => ({ CommandOutput: () => null }))
vi.mock('../src/chat/AgentContentView', () => ({ AgentContentView: () => null, AgentRead: () => null }))
vi.mock('../src/views/agent/components/RamuToolBody', () => ({ RamuToolBody: () => null }))
vi.mock('../src/views/agent/components/NoteRow', () => ({ NoteRow: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({ ThinkingRow: () => null }))
vi.mock('../src/chat/ToolText', () => ({ ToolAsked: () => null, ToolPrinted: () => null, ToolSays: () => null }))
vi.mock('../src/views/agent/hooks/useScrollFade', () => ({ useScrollFade: () => ({ current: null }) }))

const { ToolGroup } = await import('../src/views/agent/components/ToolGroup')
const { OpenRows } = await import('../src/views/agent/lib/openRows')

const call: ToolUse = {
  kind: 'tool-use',
  toolUseId: 't1',
  name: 'mcp__ramu__update_goal',
  summary: '{}',
  input: JSON.stringify({ status: 'completed', reason: 'All done' }),
}
const goal = JSON.stringify({
  id: 'g1',
  objective: 'Redesign the New routine form on desktop and phone. '.repeat(10),
  status: 'completed',
})

/** The markup of the call's row, its result recorded as the server records it. */
const markup = (isError: boolean, text: string, onOpenGoal?: () => void) => {
  const result: ToolResult = {
    kind: 'tool-result',
    toolUseId: 't1',
    isError,
    summary: text.length > 400 ? `${text.slice(0, 400)}…` : text,
    content: [{ type: 'text', text }],
  }
  return renderToStaticMarkup(
    createElement(
      OpenRows.Provider,
      { value: new OpenMemory([['tools:t1', true]]) },
      createElement(ToolGroup, {
        tools: [call],
        results: new Map([['t1', result]]),
        cwd: '/p',
        active: false,
        onOpenGoal,
      }),
    ),
  )
}

it('never reads a successful goal update with a long result as refused', () => {
  const html = markup(false, goal)
  expect(html).toContain('Completed the goal')
  expect(html).not.toContain('Goal not updated')
})

it('links goal tool rows to the goal tray when a goal is active', () => {
  const html = markup(false, goal, () => {})
  expect(html).toContain('title="Open goal"')
  expect(html).toContain('>Goal<')
})

it('reads a refused goal update as not updated', () => {
  expect(markup(true, 'Wait for the question to be answered.')).toContain('Goal not updated')
})
