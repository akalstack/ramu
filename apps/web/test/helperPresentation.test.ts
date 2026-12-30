import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { helperGlyph } from '@ramu/shared/chat/helperPresentation'
import { AgentTaskRow } from '../src/views/agent/components/AgentTaskRow'
import { AgentGroup } from '../src/views/agent/components/AgentGroup'
import type { AgentTask } from '@ramu/shared/types'
const connection = vi.hoisted(() => ({ offline: false }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (value: string, args?: Record<string, string>) => value.replace('{0}', args?.['0'] ?? ''),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHostConnection: () => connection }))
vi.mock('../src/views/agent/hooks/useElapsed', () => ({ useElapsed: () => null }))
vi.mock('../src/models/ModelSets', () => ({ modelDisplayName: (name: string) => name }))
vi.mock('../src/chat/AgentControls', () => ({ providerName: (name: string) => name }))
it('offers a capable independently running helper Stop when its parent is idle', () => {
  connection.offline = false
  const html = renderToStaticMarkup(
    createElement(AgentTaskRow, {
      task: { agentId: 'a', name: 'A', status: 'running', background: true, canStop: true },
      live: false,
      onOpen() {},
      onStop() {},
    }),
  )
  expect(html).toContain('Working')
  expect(html).toContain('Stop agent A')
  expect(html).not.toContain('Stopped')
})
it('marks disconnected helper state last-known and removes actions', () => {
  connection.offline = true
  const html = renderToStaticMarkup(
    createElement(AgentTaskRow, {
      task: { agentId: 'a', name: 'A', status: 'running', canStop: true },
      live: true,
      onOpen() {},
      onStop() {},
    }),
  )
  expect(html).toContain('Last known')
  expect(html).not.toContain('Stop agent A')
})

it('keeps helper details available without offering Stop to a viewer', () => {
  connection.offline = false
  const html = renderToStaticMarkup(
    createElement(AgentTaskRow, {
      task: { agentId: 'a', name: 'A', status: 'running', canStop: true },
      live: true,
      readOnly: true,
      onOpen() {},
      onStop() {},
    }),
  )
  expect(html).toContain('Open agent A')
  expect(html).not.toContain('Stop agent A')
})

it('names the model and effort a helper runs on beside it, and nothing when they are not known', () => {
  connection.offline = false
  const row = (task: AgentTask) =>
    renderToStaticMarkup(createElement(AgentTaskRow, { task, live: true, onOpen() {}, onStop() {} }))
  expect(
    row({
      agentId: 'a',
      name: 'Map auth',
      status: 'running',
      agentType: 'Explore',
      model: 'claude-opus-5-5',
      effort: 'high',
    }),
  ).toContain('Explore · Opus 5.5 · High')
  const unknown = row({ agentId: 'b', name: 'Map auth', status: 'running' })
  expect(unknown).not.toContain(' · ')
  expect(unknown).not.toContain('Unknown')
})

it('shows several agents as one closed line that counts how they stand behind status glyphs', () => {
  connection.offline = false
  const tasks: AgentTask[] = [
    { agentId: 'a', name: 'Check the tests', status: 'running', canStop: true },
    { agentId: 'b', name: 'Read the docs', status: 'running', canStop: true },
    { agentId: 'c', name: 'Find the bug', status: 'completed', summary: 'Found it.' },
    { agentId: 'd', name: 'Ask first', status: 'running', waitingFor: 'input' },
    { agentId: 'e', name: 'Port it', status: 'failed' },
  ]
  const html = renderToStaticMarkup(
    createElement(AgentGroup, { tasks, live: true, memoryKey: 's:a', onOpen() {}, onStop() {} }),
  )
  expect(html).toContain('5 agents')
  // What waits on the person first, then what works, then how the rest ended, each behind its own glyph.
  const order = ['1 waiting', '2 working', '1 done', '1 failed'].map((label) => html.indexOf(label))
  expect(order.every((at, index) => at > 0 && (index === 0 || at > order[index - 1]!))).toBe(true)
  expect(html.match(/data-status="(\w|-)+"/g)).toEqual([
    'data-status="needs-you"',
    'data-status="running"',
    'data-status="done"',
    'data-status="failed"',
  ])
  // Closed: no row per agent until it is opened.
  expect(html).not.toContain('Open agent Check the tests')
  expect(html).toContain('aria-expanded="false"')
})

it('names a shared model once on the group line, with its provider’s mark, and leaves differing ones to the rows', () => {
  connection.offline = false
  const tasks: AgentTask[] = ['a', 'b', 'c', 'd'].map((agentId) => ({
    agentId,
    name: `Agent ${agentId}`,
    status: 'running',
    canStop: true,
    provider: 'claude-code',
    model: 'claude-opus-5-5',
  }))
  const group = (list: AgentTask[], memoryKey: string) =>
    renderToStaticMarkup(createElement(AgentGroup, { tasks: list, live: true, memoryKey, onOpen() {}, onStop() {} }))
  const shared = group(tasks, 's:shared')
  expect(shared.match(/provider-icon/g)).toHaveLength(1)
  expect(shared).toContain('Opus 5.5')
  expect(shared).not.toContain('data-slot="spinner"')
  const mixed = group([...tasks, { agentId: 'e', name: 'Agent e', status: 'running', provider: 'codex' }], 's:mixed')
  expect(mixed).not.toContain('provider-icon')
  expect(mixed).not.toContain('Opus 5.5')
})

it('leads a row with its provider mark, badged with its status', () => {
  connection.offline = false
  const row = (task: AgentTask) =>
    renderToStaticMarkup(createElement(AgentTaskRow, { task, live: true, onOpen() {}, onStop() {} }))
  const html = row({ agentId: 'a', name: 'A', status: 'running', provider: 'claude-code', model: 'claude-opus-5-5' })
  expect(html.indexOf('provider-icon')).toBeLessThan(html.indexOf('data-status="running"'))
  expect(html.indexOf('data-status="running"')).toBeLessThan(html.indexOf('>A<'))
  expect(row({ agentId: 'a', name: 'A', status: 'running', waitingFor: 'input' })).toContain('data-status="needs-you"')
  expect(row({ agentId: 'a', name: 'A', status: 'failed' })).toContain('data-status="failed"')
  // Stop keeps its name and tooltip beside the row's button, not inside it.
  const stoppable = row({ agentId: 'a', name: 'A', status: 'running', canStop: true, startedAt: Date.now() - 5_000 })
  expect(stoppable).toContain('aria-label="Stop agent A"')
  expect(stoppable).toContain('title="Stop this agent"')
  expect(stoppable).toMatch(/5s/)
  connection.offline = true
  expect(row({ agentId: 'a', name: 'A', status: 'running' })).toContain('data-status="idle"')
})

it('leaves a working agent that has said nothing without a placeholder line', () => {
  connection.offline = false
  const row = (task: AgentTask) =>
    renderToStaticMarkup(createElement(AgentTaskRow, { task, live: true, onOpen() {}, onStop() {} }))
  const quiet = row({ agentId: 'a', name: 'A', status: 'running', canStop: true })
  // The tooltip still names its state; the line does not repeat it.
  expect(quiet).not.toContain('>Working<')
  expect(row({ agentId: 'a', name: 'A', status: 'running', summary: 'Reading App.tsx' })).toContain('Reading App.tsx')
  expect(row({ agentId: 'a', name: 'A', status: 'running', waitingFor: 'input' })).toContain('>Waiting for input<')
  connection.offline = true
  expect(row({ agentId: 'a', name: 'A', status: 'running' })).toMatch(
    /Last known · <!-- -->Working|Last known · Working/,
  )
})

it('names what a finished agent came back with, or that it finished and how long it took', () => {
  connection.offline = false
  const row = (task: AgentTask) =>
    renderToStaticMarkup(createElement(AgentTaskRow, { task, live: false, onOpen() {}, onStop() {} }))
  const reported = row({
    agentId: 'a',
    name: 'A',
    status: 'completed',
    summary: '**Verdict:** the cache is stale.\n\nDetails follow.',
  })
  expect(reported).toContain('Verdict: the cache is stale.')
  expect(reported).not.toContain('Details follow')
  const handedBack = row({
    agentId: 'a',
    name: 'A',
    status: 'completed',
    summary:
      'This agent\'s report was delivered to you as a message from "a" (its SubagentHandback call). Read it there.',
    startedAt: 1_000,
    endedAt: 50_000,
  })
  expect(handedBack).toContain('Finished')
  expect(handedBack).toContain('49s')
  expect(handedBack).not.toContain('delivered to you')
  // One line: the sub-agent badge is left to the group.
  expect(handedBack).not.toContain('Sub-agent')
})

describe('helperGlyph', () => {
  const task = { agentId: 'a', name: 'Explore', status: 'running' } as unknown as AgentTask
  it('shows work, waiting and endings in the shared status language, and nothing alive while offline', () => {
    expect(helperGlyph(task, 'running', false)).toBe('running')
    expect(helperGlyph({ ...task, waitingFor: 'input' } as AgentTask, 'running', false)).toBe('needs-you')
    expect(helperGlyph(task, 'running', true)).toBe('idle')
    expect(helperGlyph(task, 'completed', false)).toBe('done')
    expect(helperGlyph(task, 'failed', false)).toBe('failed')
  })
})

// Where the fills end up on screen is measured in scripts/smoke/desktop-smoke.mjs.
const helper = (agentId: string, status: AgentTask['status']) =>
  ({ kind: 'agent', agentId, name: agentId, status, provider: 'claude-code' }) as unknown as AgentTask
const none = () => {}
const CORNER = 'rounded-[calc(var(--radius-m)-1px)]'
const classes = (html: string, mark: string) =>
  [...html.matchAll(/class="([^"]*)"/g)].map((match) => match[1]!.split(' ')).find((words) => words.includes(mark))!

it('gives a helper that is all its card holds the card’s own corners, and one of several a row’s', () => {
  const draw = (card: boolean) =>
    classes(
      renderToStaticMarkup(
        createElement(AgentTaskRow, { task: helper('a', 'running'), live: true, onOpen: none, onStop: none, card }),
      ),
      'row-fill',
    )
  expect(draw(true)).toEqual(expect.arrayContaining([CORNER, 'p-1']))
  expect(draw(false)).toContain('rounded-(--radius-row)')
  expect(draw(false)).not.toContain('p-1')
})

it('fills a closed group’s card whole, and keeps its line inside once rows are under it', () => {
  const line = (memoryKey: string, tasks: AgentTask[]) =>
    classes(
      renderToStaticMarkup(
        createElement(AgentGroup, {
          tasks,
          live: true,
          onOpen: none,
          onStop: none,
          memoryKey,
        }),
      ),
      'bg-clip-border',
    )
  const [a, b] = [helper('a', 'completed'), helper('b', 'completed')]
  expect(line('closed', [a, b])).toEqual(expect.arrayContaining([CORNER, '-m-1', 'h-9', 'px-3']))
  // One helper with others before it starts open.
  const open = line('open', [a])
  expect(open).toEqual(expect.arrayContaining(['rounded-(--radius-row)', 'h-7', 'px-2']))
  expect(open).not.toContain('-m-1')
})
