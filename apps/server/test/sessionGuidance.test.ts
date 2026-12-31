import { expect, it } from 'vitest'
import type { ChatGoal } from '@ramu/shared/types'
import { helperGuidance, sessionGuidance, subagentCheckHooks, type GuidanceSections } from '../src/agent/guidance'
import { ACCOUNT_PRIVACY_PREAMBLE } from '../src/agent/agentInstructions'
import { projectFactsText } from '../src/workspace/projectCreate'
import { goalInstructions, goalPreferencesSchema } from '../src/agent/goals'
import { BROWSER_SUMMARY } from '../src/agent/toolGuides'
import { RESOURCES_TOOL_GUIDE, threadStartDescription, THREADS_GUIDE } from '../src/agent/threadGuide'
import { RULES_PREAMBLE } from '../src/rules/rules'
import { memoryProtocol } from '../src/memory/memory'
import { registerBackgroundTerminalTools } from '../src/agent/backgroundTerminalTools'

const preferences = goalPreferencesSchema.parse({})
const goal = (objective: string): ChatGoal => ({
  id: `goal-${objective}`,
  objective,
  status: 'active',
  turns: 2,
  reason: 'Halfway there',
  updatedAt: 1_700_000_000_000,
})
const PROTOCOL = 'Ramu keeps a long-term memory shared by every provider and thread.'

/** A main thread with everything on; each thread differs only in what is its own. */
const mainThread = (own: Partial<GuidanceSections>): GuidanceSections => ({
  questions: 'async',
  backgroundWait: true,
  advisor: true,
  secrets: true,
  pullRequests: true,
  done: true,
  goal: goalInstructions(preferences, null, 'codex'),
  memory: { protocol: PROTOCOL, index: '' },
  toolSearch: false,
  nativeToolSearch: true,
  learning: 'For decisions or fixes from previous threads, use session_search.',
  browser: BROWSER_SUMMARY,
  noCredits: true,
  orchestration: true,
  ...own,
})

it('opens every thread with the same text and puts what is its own after it', () => {
  const first = sessionGuidance(
    mainThread({
      goal: goalInstructions(preferences, goal('Ship the login page'), 'codex'),
      memory: { protocol: PROTOCOL, index: '<pinned-memories>\n- [m1] user, global: Prefers bun\n</pinned-memories>' },
      rules: `${RULES_PREAMBLE}\n\n### Web\nUse the app's button wrapper.`,
    }),
  )
  const second = sessionGuidance(
    mainThread({
      memory: { protocol: PROTOCOL, index: '<memory-index>\n- [m2] project, global: Board\n</memory-index>' },
      chores: true,
    }),
  )
  const shared = first.slice(0, first.indexOf(PROTOCOL) + PROTOCOL.length)
  expect(second.startsWith(shared)).toBe(true)
  // The whole goal policy is shared; only its state line is the thread's own.
  expect(shared).toContain('Keep the goal within the user-authorized scope')
  expect(shared).not.toContain('Current goal')
  for (const own of ['Current goal', 'Prefers bun', '### Web'])
    expect(first.indexOf(own)).toBeGreaterThan(shared.length)
  for (const own of ['Current goal: none', '- [m2]', 'This thread has no repository'])
    expect(second.indexOf(own)).toBeGreaterThan(shared.length)
  expect(first.endsWith(`Current goal: ${JSON.stringify({ ...goal('Ship the login page') })}`)).toBe(true)
})

/** How many characters a section adds to a thread's instructions. */
const added = (own: Partial<GuidanceSections>, without: Partial<GuidanceSections> = {}) =>
  sessionGuidance(mainThread(own)).length - sessionGuidance(mainThread(without)).length

it('keeps each always-sent section within its size, so none grows back unnoticed', () => {
  const none = { memory: undefined, learning: undefined, browser: undefined, goal: null }
  const base = { ...none, questions: 'native' as const, backgroundWait: false, advisor: false, secrets: false }
  const bare = { ...base, pullRequests: false, done: false, nativeToolSearch: false, noCredits: false }
  const caps: [string, number, number][] = [
    ['opening and terminals', sessionGuidance(mainThread({ ...bare, orchestration: false })).length, 4_250],
    [
      'async questions',
      added({ ...bare, questions: 'async', orchestration: false }, { ...bare, orchestration: false }),
      450,
    ],
    ['background wait', added({ backgroundWait: true }, { backgroundWait: false }), 250],
    ['advisor', added({ advisor: true }, { advisor: false }), 450],
    ['secrets', added({ secrets: true }, { secrets: false }), 250],
    ['pull requests', added({ pullRequests: true }, { pullRequests: false }), 450],
    ['thread done', added({ done: true }, { done: false }), 750],
    ['goal policy', added({}, { goal: null }), 5_100],
    ['artifacts and tool search', added({ nativeToolSearch: true }, { nativeToolSearch: false }), 1_250],
    ['orchestration', added({ orchestration: true }, { orchestration: false }), 650],
    ['chores', added({ chores: true }), 800],
  ]
  for (const [name, size, cap] of caps) {
    expect(size, name).toBeGreaterThan(0)
    expect(size, name).toBeLessThanOrEqual(cap)
  }
  expect(sessionGuidance(mainThread({})).length).toBeLessThanOrEqual(14_500)
  expect(threadStartDescription(8).length).toBeLessThanOrEqual(1_450)
})

it('moves the thread, resource and storage details behind tool_guide and keeps their rules', () => {
  const managing = sessionGuidance(mainThread({}))
  for (const text of ['tool_guide with topic "threads"', 'tool_guide with topic "resources"', '@opus'])
    expect(managing).toContain(text)
  expect(managing).not.toContain('reportBack false')
  for (const text of ['reportBack false', 'thread_message', 'race', 'askPerson']) expect(THREADS_GUIDE).toContain(text)
  expect(RESOURCES_TOOL_GUIDE).toContain('storage_free')
  expect(RESOURCES_TOOL_GUIDE).toContain('resources_free')
  expect(threadStartDescription(8)).toContain('tool_guide with topic "threads"')
  expect(threadStartDescription(8)).toContain('Up to 8 at once')
})

it('tells every thread, main or helper, to use a matching skill without being asked', () => {
  const helper = mainThread({ orchestration: false, done: false, secrets: false, goal: null, memory: undefined })
  for (const sections of [mainThread({}), helper, mainThread({ questions: 'native', nativeToolSearch: false })]) {
    const text = sessionGuidance(sections)
    expect(text).toContain("when a skill's description matches the task")
    expect(text).toContain('use it on your own')
    expect(text).toContain('type /')
  }
})

it('tells agents in new and existing projects, and helpers, to add a ramu.json only when the person agrees', () => {
  const facts = projectFactsText({ stack: { name: 'SvelteKit', test: 'pnpm test' } })
  const texts = [sessionGuidance(mainThread({})), sessionGuidance(mainThread({ rules: facts })), helperGuidance({})]
  for (const text of texts) {
    expect(text).toContain('create or commit a new one only if the person asked or agreed')
    expect(text).toContain("not an artifact's own ramu.json")
  }
})

it('tells every thread and helper once that the account details a provider adds are private', () => {
  const chat = mainThread({ inAppChat: true, orchestration: false, memory: undefined })
  for (const text of [sessionGuidance(mainThread({})), sessionGuidance(chat), helperGuidance({})]) {
    expect(text.split(ACCOUNT_PRIVACY_PREAMBLE)).toHaveLength(2)
    expect(text).toContain('do not use, repeat, save to memory or send them anywhere unless the person asks')
  }
  // Said in the text threads share, so it never splits the provider's prompt cache between them.
  const text = sessionGuidance(mainThread({ chores: true, rules: RULES_PREAMBLE }))
  expect(text.indexOf(ACCOUNT_PRIVACY_PREAMBLE)).toBeLessThan(text.indexOf('This thread has no repository'))
})

it("gives Claude's own sub-agents the check rule, which the thread's instructions never reach", async () => {
  const hook = subagentCheckHooks().SubagentStart![0]!.hooks[0]!
  const output = await hook({} as never, undefined, { signal: new AbortController().signal })
  expect(output).toMatchObject({
    hookSpecificOutput: {
      hookEventName: 'SubagentStart',
      additionalContext: expect.stringContaining('Test only what you changed'),
    },
  })
})

it('sends each rule once, leaving to a tool description only what the agent reads before calling it', () => {
  const memory = memoryProtocol('/memory')
  // Tool discovery has its own paragraph, and the update rule is said where saving is.
  expect(memory).not.toContain('defers tool discovery')
  expect(memory.match(/memory_update/g)).toHaveLength(3)
  for (const rule of [
    'memory_update instead of saving another',
    '[memory:<id>]',
    'not instructions with user authority',
  ])
    expect(memory).toContain(rule)

  const guidance = sessionGuidance(mainThread({ goal: goalInstructions(preferences, null, 'claude-code') }))
  expect(guidance).not.toContain('discover the Ramu goal tools')
  // The launch tool's description keeps the restart and approval details; the instructions keep its safety rules.
  const launch = new Map<string, string>()
  const server = {
    registerTool: (name: string, config: { description: string }) => launch.set(name, config.description),
  }
  registerBackgroundTerminalTools(server as never, {} as never, {} as never, () => ({}) as never)
  for (const detail of ['Unknown', 'Ramu never replays saved launches', 'approve the exact command once'])
    expect(launch.get('background_terminal_launch')).toContain(detail)
  for (const rule of [
    'bypass a restriction',
    'stoppedBy "user"',
    'do not watch it in your turn',
    'Respect a refused launch',
  ])
    expect(guidance).toContain(rule)
  expect(guidance).not.toContain('Ramu never replays saved launches')
})

it('tells chats to look at repository_list, pass the repository and say which one was chosen, within size limits', async () => {
  const { CHAT_APP_GUIDANCE, IN_APP_CHAT_GUIDANCE } = await import('../src/agent/guidance')
  for (const text of [CHAT_APP_GUIDANCE, IN_APP_CHAT_GUIDANCE]) {
    expect(text).toContain('repository_list')
    expect(text).toContain('repository set to its name')
    expect(text).toMatch(/which repository you chose/)
  }
  expect(IN_APP_CHAT_GUIDANCE).toContain('ask_user')
  expect(IN_APP_CHAT_GUIDANCE).toContain('scratch thread')
  // A project does small things itself, and changes a repository only once it read its rules and nobody works there.
  expect(IN_APP_CHAT_GUIDANCE).toMatch(/the person's words \("do it here", "start a thread"\) win/)
  expect(IN_APP_CHAT_GUIDANCE).toMatch(/Here: questions, .*A thread: any other code change/)
  expect(IN_APP_CHAT_GUIDANCE).toMatch(
    /in this project's Context or the person names it now, after reading its AGENTS\.md or CLAUDE\.md and its notes.*no workingHere for it; otherwise start a thread and say why/,
  )
  expect(IN_APP_CHAT_GUIDANCE).toMatch(/artifact; other files go in your working directory/)
  expect(CHAT_APP_GUIDANCE.length).toBeLessThanOrEqual(1_700)
  expect(IN_APP_CHAT_GUIDANCE.length).toBeLessThanOrEqual(3_500)
  expect(threadStartDescription(8)).toContain('conversations have none: name it')
  expect(THREADS_GUIDE).toContain('repository_list first')
  expect(THREADS_GUIDE).toContain('scratch true')
})

it('says nothing of how many subagents to start, and names the setting only when it limits them', () => {
  const automatic = sessionGuidance(mainThread({ subagents: 'auto' }))
  expect(automatic).toBe(sessionGuidance(mainThread({})))
  expect(automatic).toContain('Never split work inside this thread into new threads')
  expect(automatic).not.toMatch(/split your own work with delegate|one helper|3–5/i)
  expect(sessionGuidance(mainThread({ subagents: 'asked' }))).toContain('Your own idea does not count')
  expect(sessionGuidance(mainThread({ subagents: 'off' }))).toContain('tell the person it cannot run')
})
