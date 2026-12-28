import { describe, expect, it, vi } from 'vitest'
import {
  describeRamuTool as describeRow,
  isGoalRamuTool,
  type RamuToolCall,
  type RamuToolResult,
  normalizeToolUse,
  ramuPairedCalls,
  ramuTool,
  ramuToolMayHaveCard,
  unwrapMcpCall,
} from '../src/chat/ramuTools'
import { indonesian } from '../src/locales/id'
import type { AgentEvent, ChatGoal, Routine } from '../src/types'

const use = (name: string, input?: unknown, summary = '') => ({
  name,
  summary: summary || (input ? JSON.stringify(input) : ''),
  ...(input ? { input: JSON.stringify(input, null, 2) } : {}),
})

/** A result given as text stands for a successful one whose summary holds all of it. */
const describeRamuTool = (call: RamuToolCall, result?: string | RamuToolResult) =>
  describeRow(call, typeof result === 'string' ? { summary: result } : result)

/** A result as the server records it: the summary cut to 400 characters, the whole text in `content`. */
const recorded = (value: unknown): RamuToolResult => {
  const whole = JSON.stringify(value)
  return { summary: `${whole.slice(0, 400)}…`, content: [{ type: 'text', text: whole }], isError: false }
}
const longGoal = {
  id: 'g1',
  objective: 'Redesign the New routine form on desktop and phone. '.repeat(10),
  status: 'completed',
  reason: 'Done and verified.',
  evidence: { checks: [{ name: 'pnpm test', passed: true }], changedFiles: ['apps/web/src/RoutineForm.tsx'] },
}

describe('Ramu tool calls', () => {
  it('recognises each provider’s naming', () => {
    expect(ramuTool(use('mcp__ramu__memory_search', { query: 'tabs' }))).toEqual({
      name: 'memory_search',
      args: { query: 'tabs' },
    })
    expect(ramuTool({ name: 'memory_search', summary: 'ramu', input: '{"query":"tabs"}' })?.name).toBe('memory_search')
    expect(ramuTool(use('ramu_skill_find', { id: 's1' }))?.name).toBe('skill_find')
    expect(ramuTool(use('ramu_tools_skill_find', { id: 's1' }))?.name).toBe('skill_find')
    expect(ramuTool(use('memory_search', { query: 'x' }))).toBeNull()
    expect(ramuTool(use('mcp__other__memory_search'))).toBeNull()
    expect(ramuTool(use('mcp__ramu__made_up'))).toBeNull()
  })

  it('reads a delegate call by where the work went, on every provider', () => {
    const call = ramuTool(use('ramu_delegate', { task: 'List callers', title: 'Callers' }))!
    expect(call.name).toBe('delegate')
    expect(describeRamuTool(call, JSON.stringify({ subagent: { prompt: 'List callers' } }))).toMatchObject({
      done: 'Handed work to a sub-agent',
      subject: '“Callers”',
    })
    expect(describeRamuTool(call, JSON.stringify({ threadId: 't1', title: 'Callers on GPT' }))).toMatchObject({
      done: 'Delegated work to a helper',
      running: 'Delegating work',
      subject: '“Callers on GPT”',
    })
    expect(describeRamuTool(ramuTool(use('mcp__ramu__delegate_cancel', { threadId: 't1' }))!).done).toBe(
      'Stopped a helper',
    )
  })

  it('reads each artifact tool as a row of its own', () => {
    for (const name of [
      'artifact_preview',
      'artifact_publish',
      'artifact_show',
      'artifact_read',
      'artifact_get',
      'artifact_records',
      'artifact_published',
      'artifact_run',
    ]) {
      const call = ramuTool(use(`mcp__ramu__${name}`, { title: 'Ledger' }))
      expect(call?.name, name).toBe(name)
      expect(describeRamuTool(call!).done, name).not.toBe('Used')
    }
    expect(
      describeRamuTool(ramuTool(use('mcp__ramu__artifact_records', { action: 'add', collection: 'rows' }))!),
    ).toEqual({
      icon: 'book',
      done: 'Added a record',
      running: 'Adding a record',
      subject: 'rows',
      facts: [],
    })
  })

  it('reads a script by the MCP connector tools it called, most used first, and its failure', () => {
    const call = ramuTool(use('ramu_run_script', { code: 'return 1' }))!
    expect(call.name).toBe('run_script')
    expect(
      describeRamuTool(
        call,
        JSON.stringify({ result: [], calls: { 'linear-1a2b3c__list_issues': 10, 'linear-1a2b3c__get_issue': 117 } }),
      ),
    ).toEqual({
      icon: 'terminal',
      done: 'Ran a script',
      running: 'Running a script',
      subject: 'linear: get_issue ×117 · linear: list_issues ×10',
      facts: [{ label: 'Calls', value: '127' }],
    })
    expect(
      describeRamuTool(call, JSON.stringify({ error: 'Declined', calls: { 'sentry-abcdef__find': 1 } })).facts,
    ).toEqual([
      { label: 'Calls', value: '1' },
      { label: 'Failed', value: 'Declined' },
    ])
    expect(describeRamuTool(call).subject).toBeUndefined()
  })

  it('unwraps tool_invoke', () => {
    const call = ramuTool(
      use('mcp__ramu__tool_invoke', { name: 'memory_save', arguments: { title: 'Tabs', kind: 'user' } }),
    )
    expect(call).toEqual({ name: 'memory_save', args: { title: 'Tabs', kind: 'user' } })
    expect(ramuTool(use('mcp__ramu__tool_invoke', { name: 'tool_invoke', arguments: {} }))?.name).toBe('tool_invoke')
  })

  it('pairs only calls whose card or goal event is actually drawn in the transcript', () => {
    const goal: ChatGoal = { id: 'g1', objective: 'Ship it', status: 'active', turns: 0, reason: '', updatedAt: 1 }
    const routine = { id: 'r1', name: 'Morning brief' } as Routine
    const toolUse = (toolUseId: string, name: string, input?: unknown): AgentEvent => ({
      kind: 'tool-use',
      toolUseId,
      name,
      summary: '',
      ...(input ? { input: JSON.stringify(input) } : {}),
    })
    const toolResult = (toolUseId: string, isError = false): AgentEvent => ({
      kind: 'tool-result',
      toolUseId,
      isError,
      summary: isError ? 'boom' : '{}',
    })

    for (const name of [
      'thread_start',
      'advisor',
      'delegate',
      'show_ui',
      'routine_create',
      'routine_update',
      'ask_user',
      'set_goal',
      'update_goal',
    ])
      expect(ramuToolMayHaveCard(use(`mcp__ramu__${name}`)), name).toBe(true)
    for (const name of ['question_status', 'close_question', 'get_goal', 'memory_save', 'tool_search'])
      expect(ramuToolMayHaveCard(use(`mcp__ramu__${name}`)), name).toBe(false)
    expect(ramuToolMayHaveCard(use('Bash', { command: 'ls' }))).toBe(false)
    expect(isGoalRamuTool(use('mcp__ramu__set_goal'))).toBe(true)
    expect(isGoalRamuTool(use('mcp__ramu__update_goal'))).toBe(true)
    expect(isGoalRamuTool(use('mcp__ramu__get_goal'))).toBe(true)
    expect(isGoalRamuTool(use('mcp__ramu__thread_start'))).toBe(false)

    const agentGoalEvent: AgentEvent = { kind: 'goal', goal }
    const userGoalEvent: AgentEvent = { kind: 'goal', goal: { ...goal, status: 'paused' } }
    const events: AgentEvent[] = [
      // Card-producing calls with their card present -> paired (no duplicate tool row).
      toolUse('ts-card', 'mcp__ramu__thread_start', { threads: [{ title: 'Worker' }] }),
      { kind: 'threads-started', threads: [{ taskId: 't1', title: 'Worker', projectName: 'ramu' }] },
      toolResult('ts-card'),
      toolUse('rc-card', 'mcp__ramu__tool_invoke', { name: 'routine_create', arguments: { name: 'Morning brief' } }),
      { kind: 'routine', routine },
      toolResult('rc-card'),
      toolUse('ui-card', 'mcp__ramu__show_ui', { messages: [{ createSurface: { surfaceId: 's1' } }] }),
      {
        kind: 'inline-ui',
        surface: {
          surfaceId: 's1',
          catalogId: 'basic',
          revision: 1,
          sendDataModel: false,
          components: [],
          dataModel: {},
        },
      },
      toolResult('ui-card'),
      toolUse('ask-card', 'mcp__ramu__ask_user', { questions: [{ question: 'Pick one', options: [] }] }),
      { kind: 'question', requestId: 'q1', questions: [] },
      toolResult('ask-card'),
      toolUse('adv-card', 'mcp__ramu__advisor', { focus: 'Plan' }),
      { kind: 'threads-started', threads: [{ taskId: 't2', title: 'Advice', projectName: 'ramu' }] },
      toolResult('adv-card'),
      // Calls without a visible card -> stay visible as compact tool rows.
      toolUse('ts-declined', 'mcp__ramu__thread_start', { threads: [{ title: 'Skipped' }] }),
      toolResult('ts-declined'),
      toolUse('ru-pause', 'mcp__ramu__routine_update', { id: 'r1', paused: true }),
      toolResult('ru-pause'),
      toolUse('ui-del', 'mcp__ramu__show_ui', { messages: [{ deleteSurface: { surfaceId: 's2' } }] }),
      {
        kind: 'inline-ui',
        surface: {
          surfaceId: 's2',
          catalogId: 'basic',
          revision: 2,
          sendDataModel: false,
          deleted: true,
          components: [],
          dataModel: {},
        },
      },
      toolResult('ui-del'),
      toolUse('adv-reuse', 'mcp__ramu__advisor', { focus: 'Follow-up' }),
      toolResult('adv-reuse'),
      toolUse('qs', 'mcp__ramu__question_status', { requestId: 'q1' }),
      toolResult('qs'),
      toolUse('cq', 'mcp__ramu__close_question', { requestId: 'q1', reason: 'No longer needed' }),
      toolResult('cq'),
      // Failed call stays even if a card event somehow appeared.
      toolUse('ts-fail', 'mcp__ramu__thread_start', { threads: [{ title: 'Oops' }] }),
      { kind: 'threads-started', threads: [{ taskId: 't3', title: 'Oops', projectName: 'ramu' }] },
      toolResult('ts-fail', true),
      // Agent goal call pairs its own goal event; user goal event outside a call is not paired.
      toolUse('sg', 'mcp__ramu__set_goal', { objective: 'Ship it', continuationReason: 'Multi-part' }),
      agentGoalEvent,
      toolResult('sg'),
      userGoalEvent,
    ]
    const paired = ramuPairedCalls(events)
    expect([...paired.cardCalls].sort()).toEqual(['adv-card', 'ask-card', 'rc-card', 'ts-card', 'ui-card'])
    expect(paired.pairedGoals.has(agentGoalEvent)).toBe(true)
    expect(paired.pairedGoals.has(userGoalEvent)).toBe(false)
  })

  it('reads a refused goal update as not updated, not as the status it asked for', () => {
    const call = { name: 'update_goal', args: { status: 'completed', reason: 'All done' } }
    expect(describeRamuTool(call)).toMatchObject({
      done: 'Completed the goal',
      running: 'Completing the goal',
      subject: '“All done”',
    })
    const refused = { summary: 'Wait for the question to be answered.', isError: true }
    expect(describeRamuTool(call, refused)).toEqual(expect.objectContaining({ done: 'Goal not updated' }))
    expect(describeRamuTool(call, refused).subject).toBeUndefined()
    expect(describeRamuTool(call, JSON.stringify({ status: 'completed', objective: 'Ship it' }))).toMatchObject({
      done: 'Completed the goal',
      subject: '“Ship it”',
    })
    expect(describeRamuTool({ name: 'update_goal', args: { status: 'paused', reason: 'Waiting' } })).toMatchObject({
      done: 'Paused the goal',
      running: 'Pausing the goal',
      subject: '“Waiting”',
    })
    expect(describeRamuTool({ name: 'update_goal', args: { status: 'blocked', reason: 'Need key' } })).toMatchObject({
      done: 'Blocked the goal',
      subject: '“Need key”',
    })
    expect(describeRamuTool({ name: 'update_goal', args: { status: 'active', reason: 'Step 1 done' } })).toMatchObject({
      done: 'Updated the goal',
      subject: '“Step 1 done”',
    })
    // Old transcript with no outcome/reason still renders cleanly.
    expect(describeRamuTool({ name: 'update_goal', args: {} })).toMatchObject({ done: 'Updated the goal' })
  })

  it('never reads a successful goal update as refused because its result is long', () => {
    const call = { name: 'update_goal', args: { status: 'completed', reason: 'All done' } }
    const updated = { done: 'Completed the goal' }
    const result = recorded(longGoal)
    expect(describeRamuTool(call, result)).toMatchObject(updated)
    // Only the cut summary is left: unreadable, but still not a refusal.
    expect(describeRamuTool(call, { summary: result.summary, isError: false })).toMatchObject(updated)
    // Codex keeps the whole MCP result in its summary, and says an error inside it.
    const codex = (extra: object) => ({ summary: JSON.stringify({ content: result.content, ...extra }) })
    expect(describeRamuTool(call, codex({}))).toMatchObject(updated)
    expect(describeRamuTool(call, codex({ isError: true })).done).toBe('Goal not updated')
  })

  it('describes thread_start, show_ui, routine, advisor and question tools in plain words with Indonesian translations', () => {
    const rows = [
      describeRamuTool({ name: 'thread_start', args: { threads: [{ title: 'Fix tests' }] } }),
      describeRamuTool({ name: 'thread_start', args: { threads: [{ title: 'A' }, { title: 'B' }] } }),
      describeRamuTool(
        { name: 'thread_start', args: { threads: [{ title: 'A' }] } },
        JSON.stringify({ declined: true }),
      ),
      describeRamuTool({ name: 'show_ui', args: { messages: [{ createSurface: {} }] } }),
      describeRamuTool({ name: 'show_ui', args: { messages: [{ deleteSurface: {} }] } }),
      describeRamuTool({ name: 'routine_create', args: { name: 'Standup' } }),
      describeRamuTool({ name: 'routine_update', args: { paused: true } }),
      describeRamuTool({ name: 'routine_update', args: { skipNext: true } }),
      describeRamuTool({ name: 'routine_update', args: { done: true } }),
      describeRamuTool({ name: 'routine_update', args: { snoozeUntil: '2026-12-16T09:00:00Z' } }),
      describeRamuTool({ name: 'ask_user', args: { questions: [{ question: 'Which DB?' }] } }),
      describeRamuTool({ name: 'ask_user', args: { questions: [{ question: 'A?' }, { question: 'B?' }] } }),
      describeRamuTool({ name: 'question_status', args: { requestId: 'q1' } }),
      describeRamuTool({ name: 'question_status', args: { requestId: 'q1', wait: true } }),
      describeRamuTool({ name: 'close_question', args: { requestId: 'q1', reason: 'Not needed' } }),
      describeRamuTool({ name: 'advisor', args: { focus: 'Check edge cases' } }),
      describeRamuTool({ name: 'set_goal', args: { objective: 'Ship it' } }),
      describeRamuTool({ name: 'update_goal', args: { status: 'completed', reason: 'Done' } }),
      describeRamuTool({ name: 'update_goal', args: { status: 'paused', reason: 'Hold' } }),
      describeRamuTool({ name: 'update_goal', args: { status: 'blocked', reason: 'Wait' } }),
    ]
    for (const row of rows) {
      expect(row.done).not.toBe('Used')
      expect(indonesian[row.done], `missing id translation for done: ${row.done}`).toBeTruthy()
      expect(indonesian[row.running], `missing id translation for running: ${row.running}`).toBeTruthy()
      for (const fact of row.facts)
        expect(indonesian[fact.label], `missing id translation for fact: ${fact.label}`).toBeTruthy()
    }
    expect(indonesian['Open goal']).toBeTruthy()
  })

  it('keeps a question check title plain and shows its status as a detail', () => {
    const row = describeRamuTool(
      ramuTool(use('mcp__ramu__question_status', { requestId: 'r1' }))!,
      '{"status":"answered"}',
    )
    expect(row.done).toBe('Checked a question')
    expect(row.subject).toBeUndefined()
    expect(row.facts).toEqual([{ label: 'Status', value: 'answered' }])
  })

  it('reads the other rows from the whole of a long result too', () => {
    expect(describeRamuTool({ name: 'get_goal', args: {} }, recorded(longGoal))).toMatchObject({
      subject: expect.stringContaining('Redesign the New routine form'),
      facts: [{ label: 'Status', value: 'completed' }],
    })
    const install = { name: 'skill_install', args: { source: 'x/y' } }
    expect(describeRamuTool(install, recorded({ path: 'p'.repeat(500), cancelled: true })).done).toBe(
      'Cancelled skill installation',
    )
  })

  it('describes goal and surface tools cleanly', () => {
    expect(
      describeRamuTool({
        name: 'set_goal',
        args: { objective: 'Add Windows support', continuationReason: 'Multi-step' },
      }),
    ).toMatchObject({
      done: 'Set a goal',
      subject: '“Add Windows support”',
      facts: [{ label: 'Why', value: 'Multi-step' }],
    })
    expect(
      describeRamuTool({ name: 'test_device_open', args: { platform: 'ios', deviceId: 'iPhone 16' } }),
    ).toMatchObject({
      done: 'Opened test device',
      subject: 'iPhone 16',
      facts: [{ label: 'Platform', value: 'ios' }],
    })
    expect(describeRamuTool({ name: 'browser_navigate', args: { url: 'http://localhost:3000' } })).toMatchObject({
      done: 'Navigated browser',
      subject: 'http://localhost:3000',
    })
  })

  it('describes calls without raw JSON', () => {
    expect(
      describeRamuTool({
        name: 'memory_save',
        args: { title: 'Tabs', kind: 'user', scope: 'global', content: 'Uses tabs' },
      }),
    ).toMatchObject({ done: 'Saved memory', running: 'Saving memory', subject: '“Tabs”', icon: 'brain' })
    expect(
      describeRamuTool({ name: 'skill_find', args: { id: 's1' } }, JSON.stringify({ name: 'Release steps' })).subject,
    ).toBe('“Release steps”')
    expect(describeRamuTool({ name: 'routine_update', args: { paused: false } }).done).toBe('Resumed a routine')
    expect(describeRamuTool({ name: 'memory_read', args: { id: 'm1' } }, 'not json').subject).toBeUndefined()
  })

  it('reads skill_find and skill_update by what each call did', () => {
    expect(describeRamuTool({ name: 'skill_find', args: {} }).done).toBe('Listed skills')
    expect(describeRamuTool({ name: 'skill_find', args: { query: 'deploy' } })).toMatchObject({
      done: 'Searched skills',
      subject: '“deploy”',
    })
    const update = (args: Record<string, unknown>, data: unknown) =>
      describeRamuTool({ name: 'skill_update', args: { id: 's', ...args } }, JSON.stringify(data)).done
    expect(update({ scope: 'user' }, { moved: true })).toBe('Moved skill')
    expect(update({ fromSource: true }, { name: 'retry' })).toBe('Updated skill from source')
    expect(update({ fix: true, reason: 'r' }, { status: 'waiting', revision: 2 })).toBe('Proposed a skill fix')
    expect(update({ fix: true, reason: 'r' }, { status: 'applied', revision: 3 })).toBe('Fixed skill')
    const learned = (status: string) =>
      describeRamuTool(
        { name: 'skill_update', args: { fix: true, name: 'release-app', reason: 'r' } },
        JSON.stringify({ status, name: 'release-app' }),
      )
    expect(learned('applied')).toMatchObject({ done: 'Learned skill', subject: '“release-app”' })
    expect(learned('waiting').done).toBe('Proposed a new skill')
    expect(update({ content: 'x' }, { copiedFrom: 'a' })).toBe('Saved skill as your copy')
    expect(describeRamuTool({ name: 'skill_remove', args: { id: 's', disable: true } }).done).toBe('Disabled skill')
  })
})

describe('review thread library tools', () => {
  it('reads each edit as a sentence with its subject and reason', () => {
    const forgot = describeRamuTool(
      { name: 'memory_forget', args: { id: 'a', reason: 'Outdated' } },
      JSON.stringify({ title: 'Old note', status: 'archived' }),
    )
    expect(forgot).toMatchObject({ done: 'Forgot a memory', subject: '“Old note”' })
    expect(forgot.facts).toEqual([{ label: 'Why', value: 'Outdated' }])
    expect(
      describeRamuTool(
        { name: 'skill_remove', args: { id: 's', reason: 'Redundant' } },
        JSON.stringify({ name: 'retry', status: 'archived' }),
      ),
    ).toMatchObject({ done: 'Archived skill', subject: '“retry”' })
    expect(
      describeRamuTool(
        { name: 'skill_update', args: { id: 's', reason: 'Clearer' } },
        JSON.stringify({ name: 'retry' }),
      ),
    ).toMatchObject({ done: 'Updated skill', subject: '“retry”' })
  })

  it('no longer knows the tools that were folded into others', () => {
    for (const name of [
      'memory_archive',
      'memory_restore',
      'memory_merge',
      'skill_inspect',
      'skill_list',
      'skill_archive',
      'skill_restore',
      'skill_disable',
      'skill_move',
      'skill_update_from_source',
      'watch_pull_request',
      'unwatch_pull_request',
    ])
      expect(ramuTool(use(`mcp__ramu__${name}`, { id: 'x' })), name).toBeNull()
  })
})

describe('protected edits in review threads', () => {
  it('marks a protected item changed at the user’s request, and only then', () => {
    const marked = describeRamuTool(
      { name: 'memory_update', args: { id: 'm', reason: 'Asked', userRequested: true, userRequest: 'reword it' } },
      JSON.stringify({ title: 'Tabs', protectedChange: true, userRequest: 'reword it' }),
    )
    expect(marked.facts.slice(0, 2)).toEqual([
      { label: 'Protected', value: 'Protected item changed at your request' },
      { label: 'You asked', value: '“reword it”' },
    ])
    const plain = describeRamuTool(
      { name: 'memory_update', args: { id: 'm', reason: 'r' } },
      JSON.stringify({ title: 'x' }),
    )
    expect(plain.facts.map((fact) => fact.label)).toEqual(['Why'])
    // A refused call returns an error text, never the mark.
    expect(
      describeRamuTool({ name: 'skill_update', args: { id: 's', userRequested: true } }, 'This skill is pinned').facts,
    ).toEqual([])
  })

  it('reads a wait on the agent own background command as waiting, cleared or not found', () => {
    const call = (args: Record<string, unknown>) => ramuTool(use('mcp__ramu__background_wait', args))!
    const found = JSON.stringify({ matched: ['b1'], unmatched: [] })
    expect(describeRamuTool(call({ taskIds: ['b1'] }), found)).toMatchObject({
      done: 'Waiting on a background command',
      icon: 'terminal',
      facts: [],
    })
    expect(describeRamuTool(call({ taskIds: ['b1'], waiting: false }), found).done).toBe(
      'Stopped waiting on a background command',
    )
    expect(describeRamuTool(call({ taskIds: ['x'] }), JSON.stringify({ matched: [], unmatched: ['x'] })).done).toBe(
      'Found no background command to wait on',
    )
  })

  it('reads background command waits by what came of them', () => {
    const call = (args: Record<string, unknown>) => ramuTool(use('mcp__ramu__background_terminal_wait', args))!
    const waiting = describeRamuTool(call({ ids: ['a'], outputIncludes: ['ready'] }))
    expect(waiting.running).toBe('Waiting for output')
    const result = (value: unknown) => JSON.stringify(value)
    const saw = describeRamuTool(
      call({ ids: ['a'], outputIncludes: ['ready'] }),
      result({
        reason: 'matched',
        waitedMs: 4200,
        matched: { id: 'a', text: 'ready' },
        commands: [{ command: 'pnpm dev', state: 'running' }],
      }),
    )
    expect(saw).toMatchObject({ done: 'Saw', subject: '“ready”', icon: 'terminal' })
    expect(saw.facts).toEqual([
      { label: 'Command', value: 'pnpm dev' },
      { label: 'Waited', value: '4s' },
    ])
    const failed = describeRamuTool(
      call({ ids: ['a', 'b'], mode: 'all' }),
      result({
        reason: 'exited',
        waitedMs: 90_000,
        commands: [
          { command: 'pnpm lint', state: 'exited', exitCode: 0 },
          { command: 'pnpm test', state: 'failed', exitCode: 1 },
        ],
      }),
    )
    expect(failed).toMatchObject({ done: 'Background command failed', subject: 'pnpm lint, pnpm test' })
    expect(failed.facts).toContainEqual({ label: 'Exit code', value: '1' })
    expect(
      describeRamuTool(call({ ids: ['a'] }), result({ reason: 'timeout', waitedMs: 300_000, commands: [] })).done,
    ).toBe('Stopped waiting')
    expect(
      describeRamuTool(ramuTool(use('mcp__ramu__background_terminal_launch', { command: 'pnpm dev' }))!).subject,
    ).toBe('pnpm dev')
  })

  it('names the background command a launch started, so its output can be opened from the row', () => {
    const call = ramuTool(use('mcp__ramu__background_terminal_launch', { command: 'pnpm dev' }))!
    const launched = { isError: false, summary: JSON.stringify({ id: 'term-1', command: 'pnpm dev' }) }
    expect(describeRamuTool(call, launched).terminal).toBe('term-1')
    expect(describeRamuTool(call).terminal).toBeUndefined()
  })
})

it('reads a catalog call as the tool it ran, pull request tools included', () => {
  const call = ramuTool({
    name: 'mcp__ramu__tool_invoke',
    summary: '',
    input: JSON.stringify({ name: 'pull_request_reply', arguments: { pullRequest: 'https://x/pr/4', body: 'Fixed.' } }),
  })
  expect(call).toEqual({ name: 'pull_request_reply', args: { pullRequest: 'https://x/pr/4', body: 'Fixed.' } })
  expect(describeRamuTool(call!)).toMatchObject({ done: 'Replied on pull request', subject: '“Fixed.”' })
  // A tool this list does not name yet still reads as itself, not as tool_invoke.
  const unknown = ramuTool({
    name: 'mcp__ramu__tool_invoke',
    summary: '',
    input: JSON.stringify({ name: 'brand_new_tool', arguments: {} }),
  })
  expect(describeRamuTool(unknown!)).toMatchObject({ done: 'Used', subject: 'brand new tool' })
})

it('names a guide an agent read, through either route', () => {
  const direct = ramuTool({ name: 'mcp__ramu__tool_guide', summary: '', input: '{"topic":"test-device"}' })!
  expect(describeRamuTool(direct)).toMatchObject({ done: 'Read a tool guide', subject: 'test device' })
  const invoked = ramuTool({
    name: 'mcp__ramu__tool_invoke',
    summary: '',
    input: '{"name":"tool_guide","arguments":{"topic":"browser"}}',
  })!
  expect(describeRamuTool(invoked)).toMatchObject({ running: 'Reading a tool guide', subject: 'browser' })
})

describe('MCP proxy and tool_invoke unwrapping', () => {
  const antigravityPayload = {
    Arguments: {
      arguments: {
        platform: 'ios',
        reason:
          'Verify pull request files paging, Changes view, and FileViewer scroll behavior on a small and large file',
      },
      name: 'test_device_open',
    },
    ServerName: 'ramu',
    ToolName: 'tool_invoke',
  }

  it('unwraps Antigravity call_mcp_tool + tool_invoke into the real Ramu tool and clean arguments', () => {
    const raw = {
      name: 'call_mcp_tool',
      title: 'MCP Tool tool_invoke',
      toolKind: 'execute' as const,
      summary: JSON.stringify(antigravityPayload, null, 2),
      input: JSON.stringify(antigravityPayload, null, 2),
    }
    const call = ramuTool(raw)
    expect(call).toEqual({
      name: 'test_device_open',
      args: antigravityPayload.Arguments.arguments,
    })
    expect(describeRamuTool(call!)).toMatchObject({
      done: 'Opened test device',
      running: 'Opening test device',
      subject: 'ios',
      facts: [{ label: 'Platform', value: 'ios' }],
    })
    const normalized = normalizeToolUse(raw)
    expect(normalized).toMatchObject({
      name: 'mcp__ramu__test_device_open',
      toolKind: 'other',
      input: JSON.stringify(antigravityPayload.Arguments.arguments, null, 2),
    })
    expect(normalized.title).toBeUndefined()
  })

  it('unwraps casing variants, stringified arguments, and non-Ramu MCP servers', () => {
    const camel = unwrapMcpCall({
      name: 'other',
      summary: '',
      input: JSON.stringify({
        serverName: 'ramu',
        toolName: 'tool_invoke',
        arguments: JSON.stringify({ name: 'memory_search', arguments: { query: 'tabs' } }),
      }),
    })
    expect(camel).toMatchObject({
      server: 'ramu',
      tool: 'memory_search',
      name: 'mcp__ramu__memory_search',
      args: { query: 'tabs' },
    })

    const snake = unwrapMcpCall({
      name: 'call_mcp_tool',
      summary: '',
      input: JSON.stringify({
        server_name: 'linear',
        tool_name: 'list_issues',
        args: { team: 'ENG' },
      }),
    })
    expect(snake).toMatchObject({
      server: 'linear',
      tool: 'list_issues',
      name: 'mcp__linear__list_issues',
      args: { team: 'ENG' },
      input: JSON.stringify({ team: 'ENG' }, null, 2),
    })
    expect(
      ramuTool({
        name: 'call_mcp_tool',
        summary: '',
        input: JSON.stringify({ server_name: 'linear', tool_name: 'list_issues', args: { team: 'ENG' } }),
      }),
    ).toBeNull()
  })

  it('omits empty unwrapped arguments and ignores non-wrapper objects', () => {
    const empty = normalizeToolUse({
      name: 'call_mcp_tool',
      title: 'MCP Tool tool_invoke',
      toolKind: 'execute' as const,
      summary: '',
      input: JSON.stringify({
        ServerName: 'ramu',
        ToolName: 'tool_invoke',
        Arguments: { name: 'test_device_stop', arguments: {} },
      }),
    })
    expect(empty.name).toBe('mcp__ramu__test_device_stop')
    expect(empty.input).toBeUndefined()
    expect(empty.title).toBeUndefined()

    const normal = {
      name: 'custom_check',
      summary: '',
      input: JSON.stringify({ server: 'prod', tool: 'curl', extra: true }),
    }
    expect(unwrapMcpCall(normal)).toBeNull()
    expect(normalizeToolUse(normal)).toBe(normal)
  })

  it('says an app was read, or looked at when its picture came with it', () => {
    const call = ramuTool(use('mcp__ramu__computer_observe', {}))!
    const row = (data: object) => describeRamuTool(call, JSON.stringify(data))
    expect(row({ app: 'Notes' })).toMatchObject({ done: 'Read', subject: 'Notes' })
    expect(row({ app: 'Notes', picture: true })).toMatchObject({ done: 'Looked at', subject: 'Notes' })
    expect(row({ width: 10 })).toMatchObject({ done: 'Looked at the screen' })
  })

  it('reads the arguments of a call only when they can hold another call', () => {
    const parse = vi.spyOn(JSON, 'parse')
    const edit = {
      name: 'Edit',
      summary: 'src/a.ts',
      input: JSON.stringify({ file_path: 'src/a.ts', new_string: 'const config = { "server": 1, "tool": 2 }' }),
    }
    expect(normalizeToolUse(edit)).toBe(edit)
    expect(ramuTool(edit)).toBeNull()
    expect(ramuTool({ name: 'Bash', summary: 'ls', input: 'ls -la' })).toBeNull()
    expect(parse).not.toHaveBeenCalled()
    parse.mockRestore()

    // An envelope that came only as the summary, spaced as a person would write it.
    const spaced = '{ "server" : "ramu", "tool" : "set_goal", "arguments" : { "objective": "Ship" } }'
    expect(ramuTool({ name: 'other', summary: spaced })).toEqual({ name: 'set_goal', args: { objective: 'Ship' } })
  })
})
