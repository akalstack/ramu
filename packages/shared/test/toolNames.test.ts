import { describe, expect, it } from 'vitest'
import { autonomyGroup, autonomyTier, stricterThanDefault } from '../src/autonomy'
import { describeRamuTool, ramuTool } from '../src/chat/ramuTools'
import { currentToolCall, currentToolName, savedToolCall } from '../src/toolNames'

const RENAMED = {
  project_list: 'repository_list',
  project_add: 'repository_add',
  project_create: 'repository_create',
  chat_instructions: 'project_instructions',
  conversation_start: 'project_start',
}

describe('tools called by an old name', () => {
  it('reach the tool they became, never another one', () => {
    for (const [old, now] of Object.entries(RENAMED)) {
      expect(currentToolName(old)).toBe(now)
      // A new name is never an old one too, so no name changes what it means.
      expect(currentToolName(now)).toBe(now)
    }
    expect(currentToolName('thread_list')).toBe('thread_list')
    expect(currentToolName('constructor')).toBe('constructor')
  })

  it('take their old inputs and scope, wherever those sit in the call', () => {
    expect(currentToolCall('thread_list', { project: 'shop', limit: 5 }).args).toEqual({ repository: 'shop', limit: 5 })
    expect(
      currentToolCall('thread_start', { threads: [{ prompt: 'a', project: 'shop' }, { prompt: 'b' }] }).args,
    ).toEqual({ threads: [{ prompt: 'a', repository: 'shop' }, { prompt: 'b' }] })
    expect(currentToolCall('routine_update', { id: 'r', input: { projectId: 'p' } }).args).toEqual({
      id: 'r',
      input: { repositoryId: 'p' },
    })
    expect(currentToolCall('memory_save', { scope: 'project' }).args).toEqual({ scope: 'repository' })
    // Elsewhere the word is the person's own, such as a kind of note.
    expect(currentToolCall('memory_save', { kind: 'project' }).args).toEqual({ kind: 'project' })
    expect(currentToolCall('artifact_records', { data: { project: 'x' } }).args).toEqual({ data: { project: 'x' } })
  })

  it('refuse an input given under both names with different values', () => {
    expect(currentToolCall('thread_list', { project: 'shop', repository: 'shop' }).args).toEqual({ repository: 'shop' })
    expect(() => currentToolCall('thread_list', { project: 'shop', repository: 'api' })).toThrow(
      'repository and project name different repositories',
    )
    expect(() => currentToolCall('card_update', { parts: [{ project: 'shop', repository: 'api' }] })).toThrow()
  })

  it('are held to the same choice by the autonomy policy', () => {
    for (const [old, now] of Object.entries(RENAMED)) {
      expect(autonomyGroup(old)).toBe(autonomyGroup(now))
      for (const input of [{}, { force: true }]) expect(autonomyTier(old, input)).toBe(autonomyTier(now, input))
    }
    const asks = { projects: 'ask', lookups: 'ask' } as const
    for (const name of ['project_add', 'repository_add', 'project_create', 'repository_create', 'project_list'])
      expect(stricterThanDefault(name, {}, asks), name).toBe(true)
  })

  it('keep their label and icon in old transcripts', () => {
    const row = (name: string, input: object) =>
      describeRamuTool(ramuTool({ name: `mcp__ramu__${name}`, summary: '', input: JSON.stringify(input) })!)
    for (const [old, now] of Object.entries(RENAMED)) expect(row(old, {})).toEqual(row(now, {}))
    expect(row('project_add', {})).toMatchObject({ done: 'Added a repository', icon: 'wrench' })
    expect(row('thread_list', { project: 'shop' })).toEqual(row('thread_list', { repository: 'shop' }))
  })
})

it('turns a call of a merged tool into the call that does the same', () => {
  const look = { name: 'browser_snapshot', args: { tabId: 't', picture: true, outline: false } }
  expect(currentToolCall('browser_screenshot', { tabId: 't' })).toEqual(look)
  expect(currentToolCall('browser_screenshot', undefined).args).toEqual({ picture: true, outline: false })
  expect(currentToolCall('browser_snapshot', { tabId: 't' }).args).toEqual({ tabId: 't' })
  expect(autonomyGroup('browser_screenshot')).toBe(autonomyGroup('browser_snapshot'))
  const said = (name: string, input: object) =>
    describeRamuTool(ramuTool({ name: `mcp__ramu__${name}`, summary: '', input: JSON.stringify(input) })!).done
  expect(said('browser_screenshot', {})).toBe('Looked at the page')
  expect(said('browser_snapshot', { save: true })).toBe('Looked at the page')
  expect(said('browser_snapshot', {})).toBe('Read the page')
  // Neither tool was the other's old name, so an approval of one is never taken for the other.
  for (const tool of ['mcp__ramu__browser_snapshot', 'mcp__ramu__browser_screenshot'])
    expect(savedToolCall(tool, {})).toEqual({ tool, input: {} })
})

it('gives a call the key it was approved under before the rename', () => {
  const old = { tool: 'mcp__ramu__project_add', input: { path: '/work/shop' } }
  expect(savedToolCall('mcp__ramu__repository_add', old.input)).toEqual(old)
  expect(savedToolCall(old.tool, old.input)).toEqual(old)
  expect(savedToolCall('mcp__ramu__skill_install', { source: 'a/b', scope: 'repository' }).input).toEqual({
    source: 'a/b',
    scope: 'project',
  })
  const invoked = (name: string) => ({ name, arguments: { path: '/work/shop' } })
  expect(savedToolCall('mcp__ramu__tool_invoke', invoked('repository_add')).input).toEqual(invoked('project_add'))
  // Another server's tool of the same name is not Ramu's.
  expect(savedToolCall('mcp__other__repository_add', {}).tool).toBe('mcp__other__repository_add')
})
