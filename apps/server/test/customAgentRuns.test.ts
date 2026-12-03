import { describe, expect, it, vi } from 'vitest'
import type { CustomAgent } from '@ramu/shared/customAgents'
import {
  DEFAULT_APP_PREFERENCES,
  type AgentEvent,
  type AgentQuestion,
  type AgentSessionInfo,
  type AppPreferences,
} from '@ramu/shared/types'
import { CustomAgentRuns, type CustomAgentRunsHost } from '../src/agent/customAgentRuns'
import type { SubagentInput, SubagentResult } from '../src/agent/types'

const agent = (name: string, patch: Partial<CustomAgent> = {}): CustomAgent => ({
  id: name,
  name,
  description: `${name} work.`,
  instructions: 'Do it.',
  model: null,
  readOnly: true,
  updatedAt: 0,
  ...patch,
})

const turn = (text = 'Fix the bug', result: Partial<Extract<AgentEvent, { kind: 'result' }>> = {}): AgentEvent[] => [
  { kind: 'user', text },
  { kind: 'text', text: 'Done.' },
  { kind: 'result', text: 'Done.', isError: false, costUsd: null, ...result },
]

function fixture(options: { agents: CustomAgent[]; prefs?: Partial<AppPreferences['subagents']>; ask?: boolean }) {
  let events: AgentEvent[] = turn()
  let paths = ['src/app.ts']
  let review = 'review-1'
  const session = { id: 's', taskId: 't', parentId: null, provider: 'claude-code', state: 'idle' } as AgentSessionInfo
  const questions = new Map<string, { answers: Record<string, string>; questions: AgentQuestion[] }>()
  const spawned: SubagentInput[] = []
  const reports: string[] = []
  let finish: ((result: SubagentResult) => void) | undefined
  const prefs: AppPreferences = {
    ...DEFAULT_APP_PREFERENCES,
    subagents: { ...DEFAULT_APP_PREFERENCES.subagents, ...options.prefs },
    abilities: { ...DEFAULT_APP_PREFERENCES.abilities, askBeforeOtherProvider: !!options.ask },
  }
  const host: CustomAgentRunsHost = {
    agents: () => options.agents,
    preferences: () => prefs,
    get: (id) => (id === session.id ? session : { ...session, id, parentId: session.id }),
    list: () => [session],
    events: () => events,
    spawnSubagent: vi.fn(async (_parent: string, input: SubagentInput): Promise<SubagentResult> => {
      spawned.push(input)
      if (input.background)
        return { agentId: 'h', name: input.type!, status: 'running', report: '', provider: 'claude-code', model: 'm' }
      return new Promise<SubagentResult>((resolve) => {
        finish = resolve
      })
    }),
    askCustomAgentRun: (_id, _runId, header, question) => {
      const requestId = `q${questions.size + 1}`
      questions.set(requestId, {
        answers: {},
        questions: [
          {
            id: 'approve',
            header,
            question,
            multiSelect: false,
            options: [
              { label: 'Run', description: '' },
              { label: 'Skip', description: '' },
            ],
          },
        ],
      })
      return requestId
    },
    questionStatus: (_id, requestId) => {
      const entry = questions.get(requestId)!
      return { answers: entry.answers, request: { questions: entry.questions }, outcome: 'answered' }
    },
    closeQuestion: vi.fn(),
    lastTurn: () => ({ id: review, paths, endSeq: events.length }),
    report: async (_id, text) => void reports.push(text),
  }
  const runs = new CustomAgentRuns(host)
  const answer = (requestId: string, label: string) => {
    questions.get(requestId)!.answers.approve = label
    runs.observe('s', { kind: 'request-resolved', requestId, outcome: 'answered' })
  }
  return {
    runs,
    host,
    spawned,
    reports,
    questions,
    answer,
    session,
    finish: (report: string) =>
      finish?.({ agentId: 'h', name: 'x', status: 'completed', report, provider: 'claude-code', model: 'm' }),
    nextTurn: (next: AgentEvent[], changed: string[]) => {
      events = [...events, ...next]
      paths = changed
      review = `review-${events.length}`
    },
  }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('after changes', () => {
  it('starts once for a turn that changed files, as a background helper that says why it started', async () => {
    const { runs, spawned } = fixture({ agents: [agent('test-writer', { runWhen: 'after-changes' })] })
    runs.afterTurn('s')
    runs.afterTurn('s')
    await flush()
    expect(spawned).toHaveLength(1)
    expect(spawned[0]).toMatchObject({ type: 'test-writer', background: true, startedBy: 'after-changes' })
    expect(spawned[0]!.prompt).toContain('src/app.ts')
  })

  it('does not start for a turn without changes, a failed turn, a helper, or a turn that only took in a report', async () => {
    const f = fixture({ agents: [agent('test-writer', { runWhen: 'after-changes' })] })
    f.nextTurn(turn('More'), [])
    f.runs.afterTurn('s')
    f.nextTurn(turn('Again', { isError: true }), ['a.ts'])
    f.runs.afterTurn('s')
    f.nextTurn(turn('[Sub-agent "test-writer" finished]\nAdded tests.'), ['a.test.ts'])
    f.runs.afterTurn('s')
    f.runs.afterTurn('helper')
    await flush()
    expect(f.spawned).toHaveLength(0)
  })

  it('posts a Run / Skip card under Ask me first and starts only on Run', async () => {
    const f = fixture({
      agents: [agent('test-writer', { runWhen: 'after-changes' })],
      prefs: { customAgentRuns: 'ask' },
    })
    f.runs.afterTurn('s')
    expect(f.questions.get('q1')?.questions[0]?.question).toContain('test-writer')
    expect(f.spawned).toHaveLength(0)
    f.answer('q1', 'Run')
    await flush()
    expect(f.spawned).toHaveLength(1)
    f.nextTurn(turn('Next'), ['b.ts'])
    f.runs.afterTurn('s')
    f.answer('q2', 'Skip')
    await flush()
    expect(f.spawned).toHaveLength(1)
  })

  it('asks first under Automatically when the agent runs on another provider and the person asks for that', async () => {
    const f = fixture({
      agents: [
        agent('second-opinion', {
          runWhen: 'after-changes',
          model: { provider: 'codex', model: 'gpt', effort: null },
        }),
      ],
      ask: true,
    })
    f.runs.afterTurn('s')
    await flush()
    expect(f.spawned).toHaveLength(0)
    expect(f.questions.get('q1')?.questions[0]?.question).toContain('Codex')
  })

  it('never starts when Off, and never starts agents saved without a time to run', async () => {
    const off = fixture({
      agents: [agent('test-writer', { runWhen: 'after-changes' })],
      prefs: { customAgentRuns: 'off' },
    })
    off.runs.afterTurn('s')
    expect(await off.runs.beforeShip('s', 'commit')).toBe('')
    const old = fixture({ agents: [agent('reviewer')] })
    old.runs.afterTurn('s')
    expect(await old.runs.beforeShip('s', 'commit')).toBe('')
    await flush()
    expect(off.spawned).toHaveLength(0)
    expect(old.spawned).toHaveLength(0)
    expect(off.questions.size + old.questions.size).toBe(0)
  })
})

describe('before a commit or pull request', () => {
  it('waits for the report and returns it, once until the person sends another message', async () => {
    const f = fixture({ agents: [agent('security-reviewer', { runWhen: 'before-ship' })] })
    const shipped = f.runs.beforeShip('s', 'commit')
    await flush()
    expect(f.spawned[0]).toMatchObject({ type: 'security-reviewer', startedBy: 'before-ship' })
    expect(f.spawned[0]!.background).toBeFalsy()
    f.finish('No problems found.')
    expect(await shipped).toContain('No problems found.')
    // The pull request right after the commit reuses the report.
    expect(await f.runs.beforeShip('s', 'pull-request')).toContain('No problems found.')
    expect(f.spawned).toHaveLength(1)
    // A helper's report arriving is not a new message from the person.
    f.nextTurn(turn('[Sub-agent "security-reviewer" finished]\nNo problems found.'), [])
    expect(await f.runs.beforeShip('s', 'commit')).toContain('No problems found.')
    expect(f.spawned).toHaveLength(1)
  })

  it('hands the report to the thread for a commit made from the app', async () => {
    const f = fixture({ agents: [agent('security-reviewer', { runWhen: 'before-ship' })] })
    const committed = f.runs.beforeShipInTask('t', 'commit')
    await flush()
    f.finish('Validate the input on line 3.')
    await committed
    expect(f.reports).toEqual([expect.stringContaining('Validate the input on line 3.')])
  })

  it('asks under Ask me first and runs after Run', async () => {
    const f = fixture({
      agents: [agent('security-reviewer', { runWhen: 'before-ship' })],
      prefs: { customAgentRuns: 'ask' },
    })
    const shipped = f.runs.beforeShip('s', 'ship')
    await flush()
    expect(f.spawned).toHaveLength(0)
    f.answer('q1', 'Run')
    await flush()
    f.finish('Looks safe.')
    expect(await shipped).toContain('Looks safe.')
  })

  it('goes ahead without a report after Skip', async () => {
    const f = fixture({
      agents: [agent('security-reviewer', { runWhen: 'before-ship' })],
      prefs: { customAgentRuns: 'ask' },
    })
    const shipped = f.runs.beforeShip('s', 'ship')
    await flush()
    f.answer('q1', 'Skip')
    expect(await shipped).toBe('')
    expect(f.spawned).toHaveLength(0)
  })
})
