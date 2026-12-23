import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ToolGroup } from '../src/views/agent/components/ToolGroup'
import { TurnSummary } from '../src/views/agent/components/TurnSummary'
import { OpenMemory } from '@ramu/shared/chat/openFolds'
import { earlierKey, foldTurn, OpenRows, rememberedRows, summaryKey } from '../src/views/agent/lib/openRows'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/chat/CommandOutput', () => ({ CommandOutput: () => null }))
vi.mock('../src/workspace/workspace', () => ({ useHostTask: () => undefined }))
vi.mock('../src/chat/AgentContentView', () => ({ AgentContentView: () => null, AgentRead: () => null }))
vi.mock('../src/views/agent/components/RamuToolBody', () => ({ RamuToolBody: () => null }))
vi.mock('../src/views/agent/components/ThinkingRow', () => ({ ThinkingRow: () => null }))
vi.mock('../src/views/agent/components/ShadowPre', () => ({ ShadowPre: () => null }))

const read = { kind: 'tool-use' as const, toolUseId: 'read', name: 'Read', summary: 'file.ts' }
const edit = { kind: 'tool-use' as const, toolUseId: 'edit', name: 'Edit', summary: 'file.ts' }
const within = (memory: OpenMemory, child: ReactNode) =>
  renderToStaticMarkup(createElement(OpenRows.Provider, { value: memory }, child))
const group = createElement(ToolGroup, { tools: [read, edit], results: new Map(), cwd: '', active: false })

const summary = (memory: OpenMemory, inside?: string[]) =>
  within(
    memory,
    createElement(TurnSummary, {
      label: 'Changed a file · 5s',
      memoryKey: 'summary:seq:4',
      inside,
      children: 'steps',
    }),
  )

// The list draws a row again, or drops it and brings it back, while the agent works; a row the reader opened stays open.
it('opens a tool group the reader left open when it is drawn again', () => {
  expect(within(new OpenMemory(), group)).not.toContain('aria-expanded="true"')
  const html = within(new OpenMemory([['tools:read', true]]), group)
  expect(html).toContain('aria-expanded="true"')
  expect(html).toContain('data-tool-use-id="edit"')
})

it('opens one call in a group the reader left open', () => {
  const html = within(
    new OpenMemory([
      ['tools:read', true],
      ['tool:edit', true],
    ]),
    group,
  )
  expect(html.match(/aria-expanded="true"/g)).toHaveLength(2)
})

it('opens a folded turn the reader left open', () => {
  expect(summary(new OpenMemory())).toContain('aria-expanded="false"')
  expect(summary(new OpenMemory([['summary:seq:4', true]]))).toContain('aria-expanded="true"')
})

it('keeps a call the person opened in view when the run it is in finishes and another call joins it', () => {
  // Opened while it ran alone; a second call joined it into a group, which Ramu draws closed.
  const html = within(new OpenMemory([['tool:edit', true]]), group)
  expect(html.match(/aria-expanded="true"/g)).toHaveLength(2)
  // An automatic group nobody opened inside stays closed.
  expect(within(new OpenMemory([['tool:other', true]]), group)).not.toContain('aria-expanded="true"')
})

it('does not fold a finished turn the person opened something in, until they fold it themselves', () => {
  const memory = new OpenMemory([['tool:edit', true]])
  expect(summary(memory, ['tools:read', 'tool:edit'])).toContain('aria-expanded="true"')
  // A turn where they opened nothing folds as Ramu's own opening does.
  expect(summary(new OpenMemory(), ['tools:read', 'tool:edit'])).toContain('aria-expanded="false"')
  memory.set('summary:seq:4', false)
  expect(summary(memory, ['tools:read', 'tool:edit'])).toContain('aria-expanded="false"')
})

const sequences = new Map()
const blocks = [{ kind: 'tools' as const, tools: [read, edit] }]

it('folds the previous turn, with what was opened in it, when the next turn starts', () => {
  const memory = new OpenMemory([
    ['tool:edit', true],
    [summaryKey(blocks[0]!, sequences), true],
    [earlierKey(blocks[0]!, sequences), true],
    ['tool:elsewhere', true],
  ])
  foldTurn(memory, blocks, sequences)
  expect(memory.get('tool:edit')).toBe(false)
  expect(memory.get(summaryKey(blocks[0]!, sequences))).toBe(false)
  expect(memory.get(earlierKey(blocks[0]!, sequences))).toBe(false)
  expect(memory.get('tool:elsewhere')).toBe(true)
  expect(summary(memory, ['tools:read', 'tool:edit'])).toContain('aria-expanded="false"')
})

it('keeps what was opened in a thread while the window runs, through switching away and back', () => {
  rememberedRows('host:one').set('tool:edit', true)
  rememberedRows('host:two')
  expect(rememberedRows('host:one').get('tool:edit')).toBe(true)
  expect(rememberedRows(undefined).get('tool:edit')).toBeUndefined()
})
