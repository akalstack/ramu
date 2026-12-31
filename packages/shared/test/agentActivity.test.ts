import { goalCarriedOn } from '@ramu/shared/chat/turnResult'
import { describe, expect, it } from 'vitest'
import {
  agentActivityLabel,
  currentStep,
  latestCall,
  messageLast,
  turnStartedAt,
  turnSteps,
} from '../src/chat/agentActivity'
import { awaitedCommands, holdsTurn, turnWorkEnd } from '../src/chat/helperPresentation'
import type { AgentEvent } from '../src/types'

describe('agent activity labels', () => {
  it('says only starting or working, whatever the agent is streaming', () => {
    expect(agentActivityLabel('starting')).toBe('Starting…')
    expect(agentActivityLabel('running')).toBe('Working')
    for (const state of ['idle', 'stopped', 'failed', 'needs-input', undefined] as const)
      expect(agentActivityLabel(state)).toBeNull()
  })
})

describe('turnSteps', () => {
  it('lists the main agent’s actions since the last message, finished or running, newest last', () => {
    const events: AgentEvent[] = [
      { kind: 'tool-use', toolUseId: 'old', name: 'Bash', summary: 'ls' },
      { kind: 'user', text: 'Run the tests' },
      { kind: 'tool-use', toolUseId: 'a', name: 'Read', summary: 'src/app.ts' },
      { kind: 'tool-result', toolUseId: 'a', isError: false, summary: '' },
      { kind: 'tool-use', toolUseId: 'helper', name: 'Bash', summary: 'echo', agentId: 'h1' } as AgentEvent,
      { kind: 'tool-use', toolUseId: 'b', name: 'Bash', summary: 'pnpm test\nmore' },
    ]
    const steps = turnSteps(events)
    expect(steps.map((step) => [step.done, step.detail])).toEqual([
      [true, 'src/app.ts'],
      [false, 'pnpm test'],
    ])
    expect(turnSteps(events, 1).map((step) => step.detail)).toEqual(['pnpm test'])
  })
})

describe('the running turn clock', () => {
  const done: AgentEvent = { kind: 'result', isError: false, text: 'Done.', costUsd: null, at: 5000 }
  const asked: AgentEvent = { kind: 'user', text: 'go', at: 1000 }
  const said: AgentEvent = { kind: 'text', text: 'working', at: 2000 }

  it('starts at the message that opened the turn and runs through a message steered into it', () => {
    expect(turnStartedAt([asked, said])).toBe(1000)
    expect(turnStartedAt([asked, said, { kind: 'user', text: 'also tests', steered: true, at: 3000 }, said])).toBe(1000)
    expect(turnStartedAt([])).toBeNull()
  })

  it('stays on the turn a result closed until the agent shows new work, so waiting on sub-agents keeps one clock', () => {
    expect(turnStartedAt([asked, said, done])).toBe(1000)
    expect(turnStartedAt([asked, said, done, { kind: 'thinking', text: 'helper', agentId: 'helper', at: 6000 }])).toBe(
      1000,
    )
    expect(
      turnStartedAt([
        asked,
        said,
        done,
        { kind: 'init', provider: 'claude-code', model: 'm', cwd: '/', providerSessionId: 's', at: 7000 },
      ]),
    ).toBe(1000)
  })

  it('keeps the clock of the turn the agent carried on by itself soon after, and starts over after a long pause', () => {
    const later = (at: number): AgentEvent[] => [
      { kind: 'thinking', text: 'The checks finished', at },
      { kind: 'text', text: 'They passed.', at: at + 5000 },
    ]
    // A background command finishing a minute later carries the same turn on: its clock does not reset.
    expect(turnStartedAt([asked, said, done, ...later(90_000)])).toBe(1000)
    // Long after the turn and its helpers stopped, the work is a new piece with its own clock.
    const resumed = [asked, said, done, ...later(5000 + 11 * 60_000)]
    expect(turnStartedAt(resumed)).toBe(5000 + 11 * 60_000)
    // Its own result does not move the clock back to the first turn while sub-agents finish under it.
    expect(turnStartedAt([...resumed, { ...done, at: 5000 + 12 * 60_000 }])).toBe(5000 + 11 * 60_000)
    // A helper that ended just before counts as the turn's last work, however long it ran.
    const helper: AgentEvent = {
      kind: 'agent',
      agentId: 'tests',
      name: 'pnpm test',
      taskType: 'local_bash',
      status: 'completed',
      endedAt: 5000 + 20 * 60_000,
    }
    expect(turnStartedAt([asked, said, helper, done, ...later(5000 + 21 * 60_000)])).toBe(1000)
    // A message Ramu sent by itself (the commands the turn waited on ended) carries it on too; a person's does not.
    const wake: AgentEvent = {
      kind: 'user',
      text: 'The background commands ended.',
      from: { kind: 'ramu', title: 'Background commands ended', continues: true },
      at: 5000 + 60 * 60_000,
    }
    expect(turnStartedAt([asked, said, done, wake, ...later(5000 + 61 * 60_000)])).toBe(1000)
    expect(turnStartedAt([asked, said, done, { kind: 'user', text: 'next', at: 9000 }, ...later(10_000)])).toBe(9000)
  })

  it('keeps one clock across a goal’s turns, back to the message that started it or to where it was held', () => {
    const goal = (status: 'active' | 'paused', turns: number, at: number): AgentEvent =>
      ({
        kind: 'goal',
        goal: { id: 'g', objective: 'Ship it', status, turns, reason: '', updatedAt: at },
        at,
      }) as AgentEvent
    const work = (at: number): AgentEvent => ({ kind: 'text', text: 'More done.', at })
    const run = [
      asked,
      said,
      done,
      goal('active', 1, 9000),
      work(10_000),
      done,
      goal('active', 2, 19_000),
      work(20_000),
    ]
    expect(turnStartedAt(run)).toBe(1000)
    // Its own result keeps the same clock while sub-agents finish under it.
    expect(turnStartedAt([...run, done])).toBe(1000)
    // A goal resumed after a hold starts counting again from there: the wait was not work. So does one resumed after
    // a later turn that left it held.
    expect(
      turnStartedAt([
        asked,
        said,
        done,
        goal('paused', 1, 9000),
        work(50_000),
        { ...done },
        goal('active', 2, 59_000),
        work(60_000),
      ]),
    ).toBe(60_000)
    // Progress saved in the middle of work picked up long after is not a continuation of the turn before.
    expect(turnStartedAt([asked, said, done, work(900_000), goal('active', 2, 901_000)])).toBe(900_000)
  })

  it('starts over after a turn that ended with its goal held, in whichever order the saves came', () => {
    const minute = (n: number) => n * 60_000
    const goal = (status: string, at: number, turns = 1): AgentEvent =>
      ({
        kind: 'goal',
        goal: { id: 'g', objective: 'Ship it', status, turns, reason: '', updatedAt: at },
        at,
      }) as AgentEvent
    const asked: AgentEvent = { kind: 'user', text: 'Ship it', at: 0 }
    const work = (at: number): AgentEvent => ({ kind: 'text', text: 'Work.', at })
    const result = (at: number): AgentEvent => ({ kind: 'result', isError: false, text: '', costUsd: null, at })
    const report = (at: number, continues?: true): AgentEvent => ({
      kind: 'user',
      text: 'Done.',
      from: continues
        ? { kind: 'ramu', title: 'Commands ended', continues }
        : { kind: 'thread-message', title: 'Report', taskId: 't' },
      at,
    })
    const started = [asked, goal('active', 0, 0), work(minute(1))]
    const resumed = [goal('active', minute(180)), work(minute(181))]
    for (const status of ['paused', 'blocked', 'turn-limit']) {
      const during = [...started, goal(status, minute(9)), result(minute(10))]
      const after = [...started, result(minute(10)), goal(status, minute(10))]
      // The Resume button, a report from another thread and a finished background command, then soon after too.
      for (const held of [during, after]) {
        expect(turnStartedAt([...held, ...resumed])).toBe(minute(181))
        expect(turnStartedAt([...held, report(minute(180)), work(minute(181))])).toBe(minute(180))
        expect(turnStartedAt([...held, report(minute(180), true), work(minute(181))])).toBe(minute(180))
        expect(turnStartedAt([...held, report(minute(11), true), work(minute(12))])).toBe(minute(11))
        expect(goalCarriedOn([...held, ...resumed]).size).toBe(0)
      }
    }
    // Blocked and resumed within one turn, no wait ended it: the clock runs on.
    const unheld = [...started, goal('blocked', minute(5)), goal('active', minute(6)), result(minute(10))]
    expect(turnStartedAt([...unheld, goal('active', minute(10), 2), work(minute(11))])).toBe(0)
    // Held again in the resumed run: that wait is not work either.
    const again = [...started, goal('blocked', minute(9)), result(minute(10)), ...resumed]
    expect(
      turnStartedAt([
        ...again,
        goal('blocked', minute(182)),
        result(minute(183)),
        report(minute(300), true),
        work(minute(301)),
      ]),
    ).toBe(minute(300))
    // Resumed after a later turn that left an older hold standing: that wait is not work.
    const older = [...started, goal('blocked', minute(9)), result(minute(10)), report(minute(20)), work(minute(21))]
    expect(turnStartedAt([...older, result(minute(22)), ...resumed])).toBe(minute(181))
    // A hold left from an earlier turn is not this turn's wait: its background commands carry it on.
    const stale = [...started, goal('paused', minute(9)), result(minute(10)), report(minute(20)), work(minute(21))]
    expect(turnStartedAt([...stale, result(minute(22)), report(minute(60), true), work(minute(61))])).toBe(minute(20))
  })

  it('counts a goal from when it began, not from the work before it was set', () => {
    const goal = (status: 'active' | 'paused', turns: number, at?: number, id = 'g'): AgentEvent =>
      ({
        kind: 'goal',
        goal: { id, objective: 'Ship it', status, turns, reason: '', updatedAt: at ?? 7000 },
        ...(at === undefined ? {} : { at }),
      }) as AgentEvent
    const work = (at: number): AgentEvent => ({ kind: 'text', text: 'More done.', at })
    // Set by the agent part way through the person's turn: the goal's clock starts there and keeps running across
    // the continuations, instead of going back to 0 at each one or counting the turn before the goal.
    const set = [asked, said, goal('active', 0, 3000), done, goal('active', 1, 9000), work(10_000)]
    expect(turnStartedAt(set)).toBe(3000)
    expect(turnStartedAt([...set, done, goal('active', 2, 19_000), work(20_000)])).toBe(3000)
    // A save with no time of its own carries when the goal was saved.
    expect(turnStartedAt([asked, said, goal('active', 0), done, goal('active', 1, 9000), work(10_000)])).toBe(7000)
    // Set with /goal, the message that asks for it heads its first turn.
    expect(turnStartedAt([goal('active', 0, 500), asked, said, done, goal('active', 1, 9000), work(10_000)])).toBe(1000)
    // A new goal starts its own clock; a goal no longer active leaves the clock to the turn.
    expect(turnStartedAt([...set, goal('active', 0, 12_000, 'h'), work(13_000)])).toBe(12_000)
    expect(turnStartedAt([asked, said, goal('active', 0, 3000), goal('paused', 0, 4000)])).toBe(1000)
  })

  it('starts the work done for a message steered in too late with that message', () => {
    const late: AgentEvent = { kind: 'user', text: 'fix the header', steered: true, at: 3000 }
    const fixing: AgentEvent = { kind: 'text', text: 'Fixing the header.', at: 8000 }
    expect(turnStartedAt([asked, late, said, done, fixing])).toBe(3000)
    // A call ran after the steer, so the answer saw it and the later work is the agent's own.
    const call: AgentEvent = { kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'ls', at: 3500 }
    expect(turnStartedAt([asked, late, call, said, done, { ...fixing, at: 900_000 }])).toBe(900_000)
  })

  it('does not take an update sent with a message for one steered in too late', () => {
    const update: AgentEvent = { kind: 'user', text: 'Report', steered: true, joined: true, at: 1100 }
    const fixing: AgentEvent = { kind: 'text', text: 'Fixing the header.', at: 900_000 }
    expect(turnStartedAt([asked, update, said, done, fixing])).toBe(900_000)
  })

  it('ends a turn with the last sub-agent it waited on, within the turn after it', () => {
    const helper = { agentId: 'a', name: 'A', status: 'completed' as const, startedAt: 2000, endedAt: 60_000 }
    expect(turnWorkEnd(5000, [])).toBe(5000)
    expect(turnWorkEnd(5000, [helper])).toBe(60_000)
    expect(turnWorkEnd(5000, [{ ...helper, endedAt: undefined, durationMs: 30_000 }])).toBe(32_000)
    expect(turnWorkEnd(5000, [helper], 20_000)).toBe(20_000)
    expect(turnWorkEnd(5000, [helper], 4000)).toBe(5000)
    expect(turnWorkEnd(5000, [{ ...helper, taskType: 'local_bash' }])).toBe(5000)
    expect(turnWorkEnd(5000, [{ ...helper, resumedAt: 50_000 }])).toBe(5000)
    expect(turnWorkEnd(undefined, [helper])).toBeUndefined()
  })

  it('ends a turn with a background command the agent waited on, but not one left running beside it', () => {
    const command = {
      agentId: 'c',
      name: 'pnpm test',
      taskType: 'local_bash',
      status: 'completed' as const,
      startedAt: 2000,
      endedAt: 60_000,
    }
    expect(turnWorkEnd(5000, [command])).toBe(5000)
    expect(turnWorkEnd(5000, [{ ...command, awaited: true }])).toBe(60_000)
    expect(turnWorkEnd(5000, [{ ...command, awaited: true }], 20_000)).toBe(20_000)
    expect(turnWorkEnd(5000, [{ ...command, awaited: true, status: 'running', endedAt: undefined }])).toBe(5000)
  })

  it('counts a running sub-agent as holding the thread, but not a background command or a recovered one', () => {
    const helper = { agentId: 'a', name: 'A', status: 'running' as const }
    expect(holdsTurn(helper)).toBe(true)
    expect(holdsTurn({ ...helper, status: 'completed' })).toBe(false)
    expect(holdsTurn({ ...helper, taskType: 'local_bash' })).toBe(false)
    expect(holdsTurn({ ...helper, recovered: true })).toBe(false)
  })

  it('counts a background command as holding the thread only while it runs and the agent is waiting on it', () => {
    const command = { agentId: 'c', name: 'pnpm test', taskType: 'local_bash', status: 'running' as const }
    expect(holdsTurn(command)).toBe(false)
    expect(holdsTurn({ ...command, awaited: true })).toBe(true)
    expect(holdsTurn({ ...command, awaited: true, status: 'completed' })).toBe(false)
    expect(holdsTurn({ ...command, awaited: true, status: 'stopped' })).toBe(false)
    expect(holdsTurn({ ...command, awaited: true, recovered: true })).toBe(false)
    const events: AgentEvent[] = [
      { kind: 'agent', ...command, agentId: 'server', name: 'pnpm dev' },
      { kind: 'agent', ...command, awaited: true },
      { kind: 'agent', ...command, agentId: 'done', awaited: true, status: 'completed' },
    ]
    expect(awaitedCommands(events).map((task) => task.agentId)).toEqual(['c', 'done'])
  })
})

describe('a step that only waits on remote work', () => {
  it('says what it waits on and since when', () => {
    const events: AgentEvent[] = [
      { kind: 'user', text: 'ship it' },
      { kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'gh run watch 77 --exit-status', at: 5000 },
    ]
    expect(currentStep('running', events)).toMatchObject({ remote: { kind: 'ci', since: 5000 } })
  })

  it('is not set for a command that works on the host, or once the call ended', () => {
    const local: AgentEvent[] = [{ kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'pnpm test' }]
    expect(currentStep('running', local)?.remote).toBeUndefined()
    const ended: AgentEvent[] = [
      { kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'gh run watch 77' },
      { kind: 'tool-result', toolUseId: 'a', isError: false, summary: '' },
    ]
    expect(currentStep('running', ended)?.remote).toBeUndefined()
  })
})

describe('latestCall', () => {
  const bash = (id: string, command: string, description?: string): AgentEvent => ({
    kind: 'tool-use',
    toolUseId: id,
    name: 'Bash',
    summary: command,
    ...(description ? { title: description } : {}),
    input: JSON.stringify({ command, ...(description ? { description } : {}) }),
  })
  const call = (events: AgentEvent[]) => {
    const latest = latestCall([{ kind: 'user', text: 'Go' }, ...events])
    if (!latest) return latest
    const { icon: _, id: _id, movable: _movable, ...says } = latest
    return says
  }

  it('comes with the icon its row has', () => {
    const edit: AgentEvent = { kind: 'tool-use', toolUseId: 'e', name: 'Edit', summary: 'a.ts', input: '{}' }
    const icons = [bash('a', 'ls'), edit].map((event) => latestCall([{ kind: 'user', text: 'Go' }, event])?.icon)
    expect(new Set(icons).size).toBe(2)
    expect(icons).not.toContain(undefined)
  })

  it('says the newest call’s description, finished or not, until the next one starts', () => {
    const first = bash('a', 'git status', 'Check the working tree')
    const done: AgentEvent = { kind: 'tool-result', toolUseId: 'a', isError: false, summary: 'clean' }
    expect(call([first])).toEqual({ words: 'Check the working tree' })
    expect(call([first, done, { kind: 'text', text: 'Clean.' }])).toEqual({ words: 'Check the working tree' })
    expect(call([first, done, bash('b', 'pnpm test', 'Run the tests')])).toEqual({ words: 'Run the tests' })
    expect(call([first, { ...bash('c', 'ls', 'List a helper’s files'), agentId: 'helper' } as AgentEvent])).toEqual({
      words: 'Check the working tree',
    })
  })

  it('names the command still at work over calls that came and went beside it, and says it can be moved', () => {
    const at = (events: AgentEvent[], queued?: (id: string) => boolean) => {
      const latest = latestCall([{ kind: 'user', text: 'Go' }, ...events], queued)
      return latest && [latest.id, latest.movable]
    }
    const read: AgentEvent = { kind: 'tool-use', toolUseId: 'r', name: 'Read', summary: 'a.ts', input: '{}' }
    const end = (toolUseId: string): AgentEvent => ({ kind: 'tool-result', toolUseId, isError: false, summary: '' })
    const steer: AgentEvent = { kind: 'user', text: 'also this', steered: true }
    expect(at([bash('a', 'ls'), read])).toEqual(['a', true])
    expect(at([bash('a', 'ls'), read, end('r'), steer])).toEqual(['a', true])
    expect(at([bash('a', 'ls'), bash('b', 'ls'), read])).toEqual(['b', true])
    expect(at([bash('a', 'ls'), end('a'), read])).toEqual(['r', false])
    expect(at([read, end('r'), bash('a', 'ls'), end('a')])).toEqual(['a', false])
    expect(at([bash('a', 'ls')], (id) => id === 'a')).toEqual(['a', false])
  })

  it('knows a message sent into the turn that nothing followed yet', () => {
    const steer: AgentEvent = { kind: 'user', text: 'also this', steered: true }
    const go: AgentEvent = { kind: 'user', text: 'Go' }
    const late: AgentEvent = { kind: 'tool-result', toolUseId: 'a', isError: false, summary: '' }
    expect(messageLast([go, bash('a', 'ls'), steer])).toBe(true)
    expect(messageLast([go, bash('a', 'ls'), steer, late])).toBe(true)
    expect(messageLast([go, steer, bash('b', 'ls')])).toBe(false)
    expect(messageLast([go])).toBe(false)
  })

  it('has nothing before the turn’s first call and once the turn has a result', () => {
    const old = bash('a', 'ls', 'List files')
    expect(call([])).toBeNull()
    expect(latestCall([old, { kind: 'user', text: 'Next' }])).toBeNull()
    expect(call([old, { kind: 'result', isError: false, text: '', costUsd: null }])).toBeNull()
    expect(call([old, { kind: 'user', text: 'and this', steered: true }])).toEqual({ words: 'List files' })
  })

  it('never shows what a call was given', () => {
    const tool = (fields: Partial<Extract<AgentEvent, { kind: 'tool-use' }>>): AgentEvent => ({
      kind: 'tool-use',
      toolUseId: 't',
      name: 'Tool',
      summary: '',
      ...fields,
    })
    expect(call([bash('a', 'rm -rf build')])).toEqual({ label: 'Running a command' })
    expect(call([tool({ name: 'Read', summary: '/repo/secret.env' })])).toEqual({ label: 'Reading a file' })
    // A provider that titles a call with its command or path.
    expect(call([tool({ toolKind: 'execute', title: '`pnpm test`', summary: 'pnpm test' })])).toEqual({
      label: 'Running a command',
    })
    expect(
      call([tool({ toolKind: 'read', title: 'Read src/app.ts', locations: [{ path: '/repo/src/app.ts' }] })]),
    ).toEqual({ label: 'Reading a file' })
    // An MCP tool's `description` argument is content, not a description of the call.
    const text = 'Steps to reproduce the login bug'
    expect(
      call([tool({ name: 'mcp__jira__create_issue', title: text, input: JSON.stringify({ description: text }) })]),
    ).toEqual({ label: 'Using {name}', values: { name: 'jira: create issue' } })
  })

  it('says what is happening for a call nothing describes, never a bare verb', () => {
    const tool = (name: string, fields: Partial<Extract<AgentEvent, { kind: 'tool-use' }>> = {}): AgentEvent => ({
      kind: 'tool-use',
      toolUseId: 't',
      name,
      summary: '',
      ...fields,
    })
    const named = (name: string) => ({ label: 'Using {name}', values: { name } })
    // Ramu's own tools: each has its words, and one newer than the list is named.
    expect(call([tool('mcp__ramu__thread_message')])).toEqual({ label: 'Messaging a thread' })
    expect(call([tool('mcp__ramu__thread_queue')])).toEqual({ label: 'Checking waiting messages' })
    expect(call([tool('ramu_settings_change')])).toEqual({ label: 'Changing settings' })
    expect(call([tool('repository_list', { summary: 'ramu' })])).toEqual({ label: 'Listing repositories' })
    expect(call([tool('tool_invoke', { summary: 'ramu', input: '{"name":"gmail_search"}' })])).toEqual(
      named('gmail search'),
    )
    // Each provider's way of naming a tool.
    expect(call([tool('mcp__shared_mcp__linear-1a2b3c__get_issue')])).toEqual(named('linear: get issue'))
    expect(call([tool('jira_create_issue', { toolKind: 'other' })])).toEqual(named('jira create issue'))
    expect(call([tool('mcp', { input: '{"providerIdentifier":"jira","toolName":"get_issue"}' })])).toEqual(
      named('jira: get issue'),
    )
    expect(call([tool('todowrite', { toolKind: 'other' })])).toEqual({ label: 'Updating the to-do list' })
    expect(call([tool('ToolSearch')])).toEqual({ label: 'Looking for a tool' })
    expect(call([tool('other', { toolKind: 'other' })])).toEqual({ label: 'Using a tool' })
    expect(call([tool('think', { toolKind: 'think' })])).toEqual({ label: 'Thinking' })
  })

  it('gives the working step something after its verb', () => {
    const step = (name: string) => currentStep('running', [{ kind: 'tool-use', toolUseId: 't', name, summary: '' }])
    expect(step('mcp__jira__get_issue')).toEqual({ label: 'Using', detail: 'jira: get issue' })
    expect(step('Tool')).toEqual({ label: 'Using a tool' })
    expect(step('Bash')).toEqual({ label: 'Running a command' })
    expect(step('mcp__ramu__thread_status')).toEqual({ label: 'Checking on a thread' })
  })

  it('takes a provider’s plain title, and puts Ramu’s own tools in their words', () => {
    const events: AgentEvent[] = [
      { kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'pnpm lint', title: 'Lint the workspace' },
    ]
    expect(call(events)).toEqual({ words: 'Lint the workspace' })
    expect(
      call([{ kind: 'tool-use', toolUseId: 'm', name: 'mcp__ramu__memory_save', summary: '{"title":"x"}' }]),
    ).toEqual({ label: 'Saving memory' })
  })
})
