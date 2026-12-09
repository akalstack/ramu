import { expect, it } from 'vitest'
import { sessionGuidance, type GuidanceSections } from '../src/agent/guidance'
import {
  ARTIFACTS_SUMMARY,
  BROWSER_SUMMARY,
  COMPUTER_SUMMARY,
  registerToolGuides,
  TEST_DEVICE_SUMMARY,
} from '../src/agent/toolGuides'
import { ToolRegistry } from '../src/agent/toolRegistry'
import { selfGatedRamuTool } from '../src/agent/toolApprovals'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { NATIVE_TOOL_DISCOVERY_INSTRUCTIONS, TOOL_DISCOVERY_INSTRUCTIONS } from '../src/intelligence'
import { QUESTION_INPUT_GUIDANCE } from '@ramu/shared/chat/questions'
import { NO_AGENT_CREDITS_GUIDANCE } from '@ramu/shared/workspace/agentCredits'

it.each(['async', 'blocking'] as const)('explains free-text-only questions with %s questions enabled', (questions) => {
  const sections: GuidanceSections = {
    questions,
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
  }
  expect(sessionGuidance(sections)).toContain(QUESTION_INPUT_GUIDANCE)
})

it('adds the selected integrated-browser policy without claiming native tools were suppressed', () => {
  const sections: GuidanceSections = {
    questions: 'native',
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: true,
    learning: undefined,
  }
  expect(sessionGuidance(sections)).not.toContain(BROWSER_SUMMARY)
  const guidance = sessionGuidance({ ...sections, browser: BROWSER_SUMMARY })
  expect(guidance).toContain(BROWSER_SUMMARY)
  expect(guidance).toContain('Never bypass human control')
  expect(guidance).toContain('do not silently switch browser backends')
})

it('asks every agent to leave its credits out of commits and pull requests when the person removes them', () => {
  const sections: GuidanceSections = {
    questions: 'native',
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
  }
  expect(sessionGuidance(sections)).not.toContain(NO_AGENT_CREDITS_GUIDANCE)
  expect(sessionGuidance({ ...sections, noCredits: true })).toContain(NO_AGENT_CREDITS_GUIDANCE)
})

it('leaves staging to the agent, with no rule against committing everything', () => {
  const guidance = sessionGuidance({
    questions: 'async',
    advisor: true,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
  })
  expect(guidance).not.toContain('git add -A')
  expect(guidance).not.toContain('same checkout')
})

it('keeps the artifact guide under a provider’s own tool search, pointing at that search instead of tool_search', () => {
  const sections: GuidanceSections = {
    questions: 'native',
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    nativeToolSearch: true,
    learning: undefined,
  }
  const guidance = sessionGuidance(sections)
  expect(guidance).toContain(ARTIFACTS_SUMMARY)
  expect(guidance).toContain(NATIVE_TOOL_DISCOVERY_INSTRUCTIONS)
  // Deferred tools show only their names, so the agent loads a schema instead of guessing arguments from prose.
  expect(NATIVE_TOOL_DISCOVERY_INSTRUCTIONS).toContain('schema with your tool search before its first call')
  expect(guidance).not.toContain(TOOL_DISCOVERY_INSTRUCTIONS)
  expect(sessionGuidance({ ...sections, toolSearch: true })).toContain(TOOL_DISCOVERY_INSTRUCTIONS)
  expect(sessionGuidance({ ...sections, nativeToolSearch: false })).not.toContain(ARTIFACTS_SUMMARY)
})

it('keeps the safety and access rules in every session, with only the rest behind tool_guide', () => {
  for (const summary of [BROWSER_SUMMARY, COMPUTER_SUMMARY, TEST_DEVICE_SUMMARY]) {
    expect(summary).toContain('untrusted data')
    expect(summary).toContain('tool_guide')
  }
  expect(BROWSER_SUMMARY).toContain('browser_request_access')
  expect(BROWSER_SUMMARY).toContain('Never open downloads automatically')
  expect(COMPUTER_SUMMARY).toContain('Only the target the person granted is reachable')
  expect(COMPUTER_SUMMARY).toContain('If the person takes control, stop acting and wait')
  expect(TEST_DEVICE_SUMMARY).toContain('do not open another in this turn')
})

it('serves a guide on demand, listed even when other tools are deferred, and only for tools the session has', async () => {
  const registry = new ToolRegistry(new McpServer({ name: 'test', version: '1' }), true)
  registerToolGuides(registry.server, { artifacts: 'The artifact guide', computer: 'The computer guide' })
  const listed = registry.search('tool_guide')[0]!
  expect(listed.description).toContain('artifacts, computer')
  expect(listed.description).not.toContain('browser')
  const extra = {}
  expect(await registry.invoke('tool_guide', { topic: 'artifacts' }, extra)).toEqual({
    content: [{ type: 'text', text: 'The artifact guide' }],
  })
  expect((await registry.invoke('tool_guide', { topic: 'browser' }, extra)).isError).toBe(true)
  expect((await registry.invoke('tool_guide', { topic: '../secret' }, extra)).isError).toBe(true)
  expect(selfGatedRamuTool('tool_guide')).toBe(true)
})

it('tells only threads that can watch a pull request to wait for it that way', () => {
  const sections: GuidanceSections = {
    questions: 'native',
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
  }
  expect(sessionGuidance(sections)).not.toContain('gh --watch')
  expect(sessionGuidance({ ...sections, pullRequests: true })).toContain('gh --watch')
})

it("names in Ramu's chat guidance only the thread and search tools the chat has", () => {
  const base: GuidanceSections = {
    questions: 'native',
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
    chores: 'chat',
  }
  const full = sessionGuidance(base)
  expect(full).toContain('thread_start')
  expect(full).toContain('session_search')
  const limited = sessionGuidance({ ...base, chatTools: { threads: false, search: false } })
  for (const tool of ['thread_start', 'thread_status', 'session_search']) expect(limited).not.toContain(tool)
  expect(limited).toContain('call thread_offer')
})

it('asks every agent to describe its shell commands, so activity names the step rather than the command', () => {
  const sections: GuidanceSections = {
    questions: 'native',
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
  }
  expect(sessionGuidance(sections)).toContain('Give every shell command a short description')
})

it('has threads end delivered work with thread_done, and Ramu’s chat archive only when the person asks', () => {
  const base: GuidanceSections = {
    questions: 'native',
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
    done: true,
  }
  const thread = sessionGuidance(base)
  expect(thread).toContain('call thread_done as your last step')
  expect(thread).not.toContain('thread_archive')
  expect(sessionGuidance({ ...base, done: false })).not.toContain('thread_done')
  const chat = sessionGuidance({ ...base, chores: 'chat' })
  expect(chat).not.toContain('call thread_done as your last step')
  expect(chat).toContain('use thread_archive only when they ask')
  expect(chat).toContain('You do not set goals')
  expect(chat).toContain('follow_up')
})

it('lets Ramu’s chat use subagents for reading and research only, and sends project changes and long work to threads', () => {
  const base: GuidanceSections = {
    questions: 'native',
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
    done: false,
    chores: 'chat',
  }
  for (const chat of [
    sessionGuidance(base),
    sessionGuidance({ ...base, chatTools: { threads: false, search: false } }),
  ]) {
    expect(chat).toContain('subagents are for reading and research only')
    expect(chat).toContain('A subagent never edits, moves or deletes files in a project')
    expect(chat).toContain('are threads, not subagents')
  }
  // A thread does not get the chat's rule.
  expect(sessionGuidance({ ...base, chores: undefined })).not.toContain('subagents are for reading')
})

it('tells a thread that pushing its own branch is not delivering it, where work lands through Deliver', () => {
  const guidance = sessionGuidance({
    questions: 'async',
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
    done: true,
  })
  expect(guidance).toContain('call thread_done as your last step')
  expect(guidance).toContain("pushing this thread's own branch is not delivering it")
  expect(guidance).toContain('Ramu moves the thread to Done itself once it lands')
})
