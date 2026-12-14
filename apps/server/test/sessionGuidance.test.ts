import { expect, it } from 'vitest'
import type { ChatGoal } from '@ramu/shared/types'
import { sessionGuidance, subagentCheckHooks, type GuidanceSections } from '../src/agent/guidance'
import { goalInstructions, goalPreferencesSchema } from '../src/agent/goals'
import { BROWSER_SUMMARY } from '../src/agent/toolGuides'
import { RESOURCES_TOOL_GUIDE, threadStartDescription, THREADS_GUIDE } from '../src/agent/threadGuide'
import { RULES_PREAMBLE } from '../src/rules/rules'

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
  goal: goalInstructions(preferences, null),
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
      goal: goalInstructions(preferences, goal('Ship the login page')),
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
  for (const own of ['Current goal: none', '- [m2]', 'This thread has no project'])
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
    ['opening and terminals', sessionGuidance(mainThread({ ...bare, orchestration: false })).length, 4_900],
    [
      'async questions',
      added({ ...bare, questions: 'async', orchestration: false }, { ...bare, orchestration: false }),
      1_050,
    ],
    ['background wait', added({ backgroundWait: true }, { backgroundWait: false }), 350],
    ['advisor', added({ advisor: true }, { advisor: false }), 850],
    ['secrets', added({ secrets: true }, { secrets: false }), 250],
    ['pull requests', added({ pullRequests: true }, { pullRequests: false }), 450],
    ['thread done', added({ done: true }, { done: false }), 750],
    ['goal policy', added({}, { goal: null }), 5_400],
    ['artifacts and tool search', added({ nativeToolSearch: true }, { nativeToolSearch: false }), 1_250],
    ['orchestration', added({ orchestration: true }, { orchestration: false }), 650],
    ['chores', added({ chores: true }), 800],
  ]
  for (const [name, size, cap] of caps) {
    expect(size, name).toBeGreaterThan(0)
    expect(size, name).toBeLessThanOrEqual(cap)
  }
  expect(sessionGuidance(mainThread({})).length).toBeLessThanOrEqual(16_800)
  expect(threadStartDescription(8).length).toBeLessThanOrEqual(1_450)
})

it('moves the thread, resource and storage details behind tool_guide and keeps their rules', () => {
  const managing = sessionGuidance(mainThread({}))
  for (const text of ['tool_guide with topic "threads"', 'tool_guide with topic "resources"', '@opus'])
    expect(managing).toContain(text)
  expect(managing).not.toContain('reportBack false')
  for (const text of ['reportBack false', 'follow_up', 'thread_message', 'race', 'askPerson'])
    expect(THREADS_GUIDE).toContain(text)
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
