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
import { registerQuestionTools } from '../src/agent/questionTools'
import { NO_AGENT_CREDITS_GUIDANCE } from '@ramu/shared/workspace/agentCredits'
import { RESOURCES_TOOL_GUIDE, THREADS_GUIDE } from '../src/agent/threadGuide'

it.each(['async', 'blocking'] as const)('explains free-text-only questions with %s questions enabled', (questions) => {
  const sections: GuidanceSections = {
    questions,
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
  }
  const descriptions = new Map<string, string>()
  const server = {
    registerTool: (name: string, config: { description: string }) => descriptions.set(name, config.description),
  }
  const agents = { launchSettings: () => ({ asyncQuestions: questions === 'async' }) }
  registerQuestionTools(server as never, agents as never, 'session')
  // ask_user is always loaded, so its description carries the input rules and the instructions do not repeat them.
  expect(descriptions.get('ask_user')).toContain(QUESTION_INPUT_GUIDANCE)
  expect(descriptions.get('ask_user')).toContain('dependsOn')
  const guidance = sessionGuidance(sections)
  expect(guidance).toContain("Use Ramu's ask_user tool for clarification")
  expect(guidance).toMatch(/never assume an unanswered required decision/i)
  expect(guidance).not.toContain(QUESTION_INPUT_GUIDANCE)
  expect(descriptions.has('close_question')).toBe(questions === 'async')
  if (questions === 'async') expect(guidance).toContain('call close_question with a reason')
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
  // One description for every session, so it stays in the provider's prompt cache.
  expect(listed.description).toContain('artifacts, browser, computer, test-device, threads, resources, problems')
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
  expect(sessionGuidance(sections).toLowerCase()).not.toContain('never wait for checks with commands, sleep or --watch')
  expect(sessionGuidance({ ...sections, pullRequests: true }).toLowerCase()).toContain(
    'never wait for checks with commands, sleep or --watch',
  )
})

it('tells a managing thread how to start, follow and hand off threads, with reportBack false for work nobody waits on', () => {
  const base: GuidanceSections = {
    questions: 'native',
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
  }
  const managing = sessionGuidance({ ...base, orchestration: true })
  for (const text of [
    'thread_start',
    'thread_message',
    'tool_guide with topic "threads"',
    'tool_guide with topic "resources"',
    // A model named with @ sends the agent to the guide on running work on it.
    '@opus',
  ])
    expect(managing).toContain(text)
  for (const text of ['reportBack false', 'thread_message', '@opus']) expect(THREADS_GUIDE).toContain(text)
  expect(RESOURCES_TOOL_GUIDE).toContain('storage_free')
  expect(sessionGuidance(base)).not.toContain('topic "threads"')
  expect(sessionGuidance({ ...base, chores: true })).toContain('This thread has no repository')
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

it('has threads end delivered work with thread_done, and archive other threads only when the person asks', () => {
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
  const managing = sessionGuidance({ ...base, orchestration: true })
  expect(managing).toContain('call thread_done as your last step')
  expect(managing).not.toContain('thread_archive')
})

it('tells a thread to commit finished work, and to push or open a pull request only when asked', () => {
  const guidance = sessionGuidance({
    questions: 'async',
    advisor: false,
    goal: null,
    memory: undefined,
    toolSearch: false,
    learning: undefined,
    done: true,
  })
  expect(guidance).toContain("commit it on this thread's branch")
  expect(guidance).toContain('only when the person asked for it or approved it')
})
