import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  addConnector,
  openMemoryNote,
  openPlugin,
  openToolSettings,
  reviewSkillInstall,
  toolPageOf,
  useToolSettingsTarget,
} from '../src/connectors/openToolSettings'

let events: { type: string; detail: unknown }[]

beforeEach(() => {
  events = []
  const target = new EventTarget()
  for (const type of ['ramu:navigate', 'ramu:section', 'ramu:tool-settings-target'])
    target.addEventListener(type, (event) => events.push({ type, detail: (event as CustomEvent).detail }))
  vi.stubGlobal('window', target)
})
afterEach(() => vi.unstubAllGlobals())

it('sends the old Settings sections for connectors, MCP servers and skills to Customize', () => {
  expect(toolPageOf('connectors')).toBe('connectors')
  expect(toolPageOf('connectors', 'Services')).toBe('connectors')
  // The MCP servers search result names the connectors section with its own title.
  expect(toolPageOf('connectors', 'MCP servers')).toBe('mcp')
  expect(toolPageOf('mcp')).toBe('mcp')
  expect(toolPageOf('skills')).toBe('skills')
  // The memory list was a part of the Memory and learning section, whose switches stay in Settings.
  expect(toolPageOf('memory', 'Saved memories')).toBe('memory')
  expect(toolPageOf('memory')).toBeNull()
  expect(toolPageOf('memory', 'Memory cleanup')).toBeNull()
  for (const other of ['git', 'appearance', 'customize', undefined]) expect(toolPageOf(other)).toBeNull()
})

it('closes what is over the window and opens the Customize place on the asked section', () => {
  openToolSettings('mcp', 'linear')
  expect(events).toEqual([
    { type: 'ramu:navigate', detail: null },
    { type: 'ramu:section', detail: 'customize' },
    { type: 'ramu:tool-settings-target', detail: { section: 'mcp', item: 'linear' } },
  ])
})

it('names the host a link is about, whatever it opens', () => {
  openToolSettings('skills', undefined, 'linux')
  openPlugin('figma', 'linux')
  addConnector('jira', 'linux')
  reviewSkillInstall('acme/skills', 'notes', undefined, 'linux')
  const targets = events.filter((event) => event.type === 'ramu:tool-settings-target').map((event) => event.detail)
  expect(targets).toMatchObject([
    { section: 'skills', host: 'linux' },
    { plugin: 'figma', host: 'linux' },
    { addConnector: 'jira', host: 'linux' },
    { installSkill: { skill: 'notes' }, host: 'linux' },
  ])
})

it('hands a target asked before Customize was shown to the place as it first opens', () => {
  openToolSettings('skills')
  const Probe = () => createElement('span', null, useToolSettingsTarget(['connectors', 'mcp', 'skills'])[0]?.section)
  expect(renderToStaticMarkup(createElement(Probe))).toBe('<span>skills</span>')
})

it('opens Memory on the exact note of the host it was saved on', () => {
  openMemoryNote('linux', 'm1')
  expect(events.at(-1)).toEqual({
    type: 'ramu:tool-settings-target',
    detail: { section: 'memory', item: 'm1', host: 'linux' },
  })
})
