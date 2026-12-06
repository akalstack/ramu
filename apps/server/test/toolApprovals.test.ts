import { describe, expect, it } from 'vitest'
import { mcpCallSkipsCard, selfGatedRamuTool } from '../src/agent/toolApprovals'

describe('mcpCallSkipsCard', () => {
  it('skips the card for MCP connector calls in every mode, since the gateway asks for each call itself', () => {
    for (const access of ['edits', 'auto', 'full'] as const)
      expect(mcpCallSkipsCard(access, 'shared_mcp', 'Linear-abc123__create_issue')).toBe(true)
  })

  it('trusts every Ramu tool in Auto and Full, and in Allow edits only those that ask or only manage the chat', () => {
    expect(mcpCallSkipsCard('auto', 'ramu', 'routine_create')).toBe(true)
    expect(mcpCallSkipsCard('full', 'ramu', 'memory_save')).toBe(true)
    for (const tool of [
      'ask_user',
      'run_script',
      'settings_change',
      'browser_click',
      'computer_observe',
      'test_device_observe',
      'test_device_tap',
      'background_wait',
      'project_list',
      'thread_status',
    ])
      expect(mcpCallSkipsCard('edits', 'ramu', tool), tool).toBe(true)
    for (const tool of [
      'routine_create',
      'memory_save',
      'generate_image',
      'test_device_open',
      'test_device_install',
      'test_device_launch',
      'test_device_open_link',
    ])
      expect(mcpCallSkipsCard('edits', 'ramu', tool), tool).toBe(false)
  })

  it('never answers for another server', () => {
    expect(mcpCallSkipsCard('auto', 'other', 'ask_user')).toBe(false)
  })
})

describe('selfGatedRamuTool', () => {
  it('judges a deferred call by the tool it invokes', () => {
    expect(selfGatedRamuTool('tool_invoke', { name: 'set_goal', arguments: {} })).toBe(true)
    expect(selfGatedRamuTool('tool_invoke', { name: 'routine_create', arguments: {} })).toBe(false)
    expect(selfGatedRamuTool('tool_invoke', {})).toBe(false)
  })

  it('asks before archiving a thread with force', () => {
    expect(selfGatedRamuTool('thread_archive', {})).toBe(true)
    expect(selfGatedRamuTool('thread_archive', { force: true })).toBe(false)
    expect(selfGatedRamuTool('tool_invoke', { name: 'thread_archive', arguments: { force: true } })).toBe(false)
    expect(selfGatedRamuTool('thread_unarchive', { threadId: 'x' })).toBe(true)
    expect(selfGatedRamuTool('thread_done', {})).toBe(true)
    expect(selfGatedRamuTool('thread_done', { force: true })).toBe(false)
    expect(selfGatedRamuTool('thread_reopen', { threadId: 'x' })).toBe(true)
  })
})
