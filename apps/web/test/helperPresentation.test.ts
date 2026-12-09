import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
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

it('shows several agents as one closed line that says how they stand', () => {
  connection.offline = false
  const tasks: AgentTask[] = [
    { agentId: 'a', name: 'Check the tests', status: 'running', canStop: true },
    { agentId: 'b', name: 'Read the docs', status: 'running', canStop: true },
    { agentId: 'c', name: 'Find the bug', status: 'completed', summary: 'Found it.' },
  ]
  const html = renderToStaticMarkup(
    createElement(AgentGroup, { tasks, live: true, memoryKey: 's:a', onOpen() {}, onStop() {} }),
  )
  expect(html).toContain('3 agents')
  expect(html).toContain('2 running · 1 done')
  // Closed: no line per agent until it is opened.
  expect(html).not.toContain('Open agent Check the tests')
  expect(html).toContain('aria-expanded="false"')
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
