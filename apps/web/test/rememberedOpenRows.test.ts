import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ToolGroup } from '../src/views/agent/components/ToolGroup'
import { TurnSummary } from '../src/views/agent/components/TurnSummary'
import { OpenMemory, turnFoldStep, type Inside } from '@ramu/shared/chat/openFolds'
import {
  blockOpenKeys,
  newestTurnState,
  OpenRows,
  openTurn,
  rememberedRows,
  runNames,
  summaryKey,
} from '../src/views/agent/lib/openRows'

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

const summary = (memory: OpenMemory, inside?: Inside[]) =>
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

it('folds only what Ramu opened when the next turn starts', () => {
  expect(turnFoldStep({ key: 'a', state: 'done' }, { key: 'b', state: 'running' })).toBe('fold')
  const stopped = new OpenMemory()
  openTurn(stopped, blocks, sequences)
  expect(stopped.get(summaryKey(blocks[0]!, sequences))).toBe(true)
  stopped.foldOwn()
  expect(stopped.get(summaryKey(blocks[0]!, sequences))).toBeUndefined()
  const opened = new OpenMemory([
    ['tool:edit', true],
    [summaryKey(blocks[0]!, sequences), true],
  ])
  opened.foldOwn()
  expect(opened.get('tool:edit')).toBe(true)
  expect(opened.get(summaryKey(blocks[0]!, sequences))).toBe(true)
})

it('opens a running turn that is stopped, unless the person closed it', () => {
  expect(turnFoldStep({ key: 'a', state: 'running' }, { key: 'a', state: 'stopped' })).toBe('open')
  expect(turnFoldStep({ key: 'a', state: 'running' }, { key: 'a', state: 'done' })).toBeNull()
  expect(turnFoldStep(undefined, { key: 'a', state: 'stopped' })).toBeNull()
  const memory = new OpenMemory([[summaryKey(blocks[0]!, sequences), false]])
  openTurn(memory, blocks, sequences)
  expect(memory.get(summaryKey(blocks[0]!, sequences))).toBe(false)
})

it('keeps a group open or closed when its first call failed and stands apart', () => {
  const rest = createElement(ToolGroup, {
    tools: [edit, { ...edit, toolUseId: 'last' }],
    results: new Map(),
    cwd: '',
    active: false,
  })
  const memory = new OpenMemory()
  memory.set(runNames([read, edit]), true)
  expect(within(memory, rest)).toContain('aria-expanded="true"')
  memory.set(runNames([read, edit]), false)
  expect(within(memory, rest)).not.toContain('aria-expanded="true"')
})

it('does not count what is open inside a closed group', () => {
  const memory = new OpenMemory([
    ['tools:read', false],
    ['tool:edit', true],
  ])
  expect(summary(memory, blockOpenKeys(blocks[0]!, sequences))).toContain('aria-expanded="false"')
  memory.set('tools:read', true)
  expect(summary(memory, blockOpenKeys(blocks[0]!, sequences))).toContain('aria-expanded="true"')
})

it('keeps what was opened in a thread while the window runs, through switching away and back', () => {
  rememberedRows('host:one').set('tool:edit', true)
  rememberedRows('host:two')
  expect(rememberedRows('host:one').get('tool:edit')).toBe(true)
  expect(rememberedRows(undefined).get('tool:edit')).toBeUndefined()
})

it('reads the newest turn as running, stopped or done as its row does', () => {
  const thread = { working: false, needsInput: false, stopped: false }
  expect(newestTurnState({}, { ...thread, working: true })).toBe('running')
  expect(newestTurnState({ ended: true }, { ...thread, working: true })).toBe('done')
  expect(newestTurnState({}, { ...thread, stopped: true })).toBe('stopped')
  expect(newestTurnState({ ended: true, interrupted: true }, thread)).toBe('stopped')
  expect(newestTurnState({ ended: true }, thread)).toBe('done')
})
