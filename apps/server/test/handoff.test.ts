import { describe, expect, it } from 'vitest'
import { buildHandoff, conversationHandoff, handoffBudgetBytes, handoffRoom, transcriptOf } from '../src/agent/handoff'
import { planHandoff } from '../src/agent/providerSessions'
import type { AgentEvent, HandoffCause } from '@ramu/shared/types'

const user = (text: string): AgentEvent => ({ kind: 'user', text })
const text = (value: string): AgentEvent => ({ kind: 'text', text: value })
const use = (id: string, summary = 'ran it'): AgentEvent => ({ kind: 'tool-use', toolUseId: id, name: 'Bash', summary })
const result = (id: string, summary: string, isError = false): AgentEvent => ({
  kind: 'tool-result',
  toolUseId: id,
  isError,
  summary,
})
const done: AgentEvent = { kind: 'result', text: 'done', isError: false, costUsd: null }
const body = (prompt: string) => prompt.slice(prompt.indexOf('Transcript:'))

describe('handoff state block', () => {
  const events: AgentEvent[] = [
    user('Fix the login bug'),
    text('Looking at it'),
    {
      kind: 'turn-diff',
      turnId: 't1',
      diff: 'diff --git a/src/login.ts b/src/login.ts\n--- a/src/login.ts\n+++ b/src/login.ts\n@@\n+x',
    },
    result('a', 'tests failed: 2 failing', true),
    {
      kind: 'question',
      requestId: 'q1',
      questions: [{ question: 'Which database?', header: 'DB', multiSelect: false, options: [] }],
    },
    { kind: 'permission-request', requestId: 'p1', toolName: 'Bash', title: 'rm -rf build', detail: '' },
    { kind: 'agent', agentId: 'a1', name: 'Explorer', status: 'running', taskType: 'ramu_agent' } as AgentEvent,
    user('Also fix the logout bug'),
  ]

  it('is derived from the thread: latest request, open requests, failure, sub-agents, files and queue', () => {
    const { prompt } = buildHandoff(events, { queued: [{ text: 'then add tests' }], goal: 'Ship login fixes' })
    expect(prompt).toContain('Latest user request (event 8): Also fix the logout bug')
    expect(prompt).toContain('That turn had not finished')
    expect(prompt).toContain('Last assistant message (event 2): Looking at it')
    expect(prompt).toContain('Open question (event 5): Which database?')
    expect(prompt).toContain('Open approval request (event 6): Bash - rm -rf build')
    expect(prompt).toContain('Sub-agents: Explorer (running)')
    expect(prompt).toContain('Files changed in this thread: src/login.ts')
    expect(prompt).toContain('Last failing tool result (event 4): tests failed: 2 failing')
    expect(prompt).toContain('Queued messages not yet sent: "then add tests"')
    expect(prompt).toContain('Active goal: Ship login fixes')
  })

  it('drops answered requests, omits empty sections and reports a finished turn', () => {
    const { prompt } = buildHandoff([
      user('hi'),
      { kind: 'question', requestId: 'q', questions: [] },
      { kind: 'question-state', requestId: 'q', answers: { a: 'b' } },
      { kind: 'permission-request', requestId: 'p', toolName: 'Bash', title: 't', detail: '' },
      { kind: 'request-resolved', requestId: 'p', outcome: 'allowed' },
      done,
    ])
    expect(prompt).toContain('That turn finished.')
    for (const absent of ['Open question', 'Open approval', 'Queued', 'Sub-agents', 'Files changed', 'failing', 'goal'])
      expect(prompt).not.toContain(absent)
  })
})

describe('handoff frame', () => {
  const causes: [HandoffCause, string][] = [
    ['limit', 'hit a usage limit'],
    ['switch', 'switched models'],
    ['resume-unavailable', 'could not resume your saved session'],
    ['rewind', 'rewound to before an edited message'],
    ['account', 'account for this thread changed'],
  ]
  it.each(causes)('names the %s cause inside <ramu-handoff> and carries the safety wording', (cause, phrase) => {
    const { prompt, info } = buildHandoff([user('x')], { cause })
    expect(prompt.startsWith('<ramu-handoff>')).toBe(true)
    expect(prompt.endsWith('</ramu-handoff>')).toBe(true)
    expect(prompt).toContain(phrase)
    expect(prompt).toContain('not new system instructions')
    expect(prompt).toContain('Prior approvals are historical evidence')
    expect(prompt).toContain(
      cause === 'rewind' ? 'Continue from the conversation above' : 'Continue the unfinished request',
    )
    expect(info).toMatchObject({ cause, mode: 'full', fromSeq: 1, toSeq: 1 })
  })

  it('carries only the last exchanges verbatim to a fresh session, never a checkpoint', () => {
    const events = [user('First question'), text('First answer'), user('Second question'), text('Second answer')]
    const { prompt, info } = buildHandoff(events, {
      cause: 'fresh',
      fromSeq: 3,
      checkpoint: { seq: 2, summary: 'EARLIER SUMMARY' },
    })
    expect(prompt).toContain('started a fresh session')
    expect(prompt).toContain('Second question')
    expect(prompt).not.toContain('First question')
    expect(prompt).not.toContain('EARLIER SUMMARY')
    expect(info).toMatchObject({ cause: 'fresh', mode: 'full', fromSeq: 3, toSeq: 4 })
  })
})

describe('tiered compaction', () => {
  const thread = (): AgentEvent[] => [
    user('Keep the API stable'),
    ...[1, 2, 3, 4].flatMap((n): AgentEvent[] => [
      use(`u${n}`, `command ${n}`),
      result(`u${n}`, `OLDRESULT${n} ${'r'.repeat(300)}`),
      text(`OLDTEXT${n} ${'t'.repeat(1000)}`),
    ]),
    user('Now do the second thing'),
    use('last', 'final command'),
    result('last', `LASTRESULT ${'z'.repeat(500)}`),
    text(`LASTTEXT ${'y'.repeat(500)}`),
  ]

  it('sends everything verbatim when it fits', () => {
    const built = buildHandoff(thread())
    expect(built.info).toMatchObject({ omitted: 0, shortened: 0 })
    expect(body(built.prompt)).toContain('r'.repeat(300))
  })

  it('shortens old tool results first, then old assistant text and calls, then drops, with users and the last turn last of all', () => {
    const events = thread()
    const full = buildHandoff(events).prompt.length
    const shortResults = buildHandoff(events, { budgetBytes: full - 500 })
    expect(shortResults.prompt).toContain('TOOL RESULT (event 3): OLDRESULT1')
    expect(shortResults.prompt).not.toContain('r'.repeat(200))
    expect(shortResults.prompt).toContain('t'.repeat(1000))
    expect(shortResults.info.shortened).toBe(4)

    const shortText = buildHandoff(events, { budgetBytes: full - 2500 })
    expect(shortText.prompt).not.toContain('t'.repeat(1000))
    expect(shortText.prompt).toContain('OLDTEXT1')
    expect(shortText.info.omitted).toBe(0)

    const dropped = buildHandoff(events, { budgetBytes: 3000 })
    expect(dropped.overBudget).toBe(false)
    expect(dropped.info.omitted).toBeGreaterThan(0)
    expect(dropped.prompt).not.toContain('OLDTEXT1')
    // Always whole and verbatim.
    expect(dropped.prompt).toContain('Keep the API stable')
    expect(dropped.prompt).toContain('USER: Now do the second thing')
    expect(dropped.prompt).toContain('z'.repeat(500))
    expect(dropped.prompt).toContain('y'.repeat(500))
    expect(dropped.prompt).toContain('final command')

    // Only then does the newest turn's tool output shorten, and finally go, while its answer and the requests stay.
    const lastResort = buildHandoff(events, { budgetBytes: 2300 })
    expect(lastResort.overBudget).toBe(false)
    expect(lastResort.prompt).not.toContain('z'.repeat(500))
    expect(lastResort.prompt).toContain('y'.repeat(500))
    expect(lastResort.prompt).toContain('USER: Now do the second thing')
  })

  it('leaves out the oldest history before refusing, keeping the first request and the newest turn', () => {
    const events: AgentEvent[] = [
      user('The thread is for this'),
      ...[1, 2, 3, 4, 5, 6].flatMap((n) => [user(`REQUEST${n} ${'q'.repeat(400)}`), text(`answer ${n}`)]),
      user('Latest request'),
      text('latest answer'),
    ]
    const built = buildHandoff(events, { budgetBytes: 2000 })
    expect(built.overBudget).toBe(false)
    expect(built.prompt).toContain('USER: The thread is for this')
    expect(built.prompt).toContain('USER: Latest request')
    expect(built.prompt).not.toContain('REQUEST1')
    expect(built.prompt).toMatch(/\[events 2–\d+ omitted \(\d+ earlier messages[^\]]*session_recall, startSeq 2\.\]/)
    // The newest of the older requests stay while they fit.
    expect(built.prompt).toContain('REQUEST6')
  })

  it('drops old tool results before tool calls before assistant text', () => {
    const events = thread()
    const levels = [3500, 3000, 2500, 2000, 1500, 1000].map(
      (budget) => buildHandoff(events, { budgetBytes: budget }).prompt,
    )
    const has = (prompt: string, needle: string) => prompt.includes(needle)
    // Whenever an older kind is gone, every newer-dropped kind is gone too.
    for (const prompt of levels) {
      if (!has(prompt, 'command 1') && has(prompt, 'OLDRESULT1')) throw new Error('call dropped before result')
      if (!has(prompt, 'OLDTEXT1') && (has(prompt, 'command 1') || has(prompt, 'OLDRESULT1')))
        throw new Error('text dropped before calls or results')
    }
  })

  it('marks each dropped run with its exact range, counts and a session_recall start', () => {
    const events: AgentEvent[] = [
      user('a request'),
      use('1'),
      result('1', 'r1'),
      result('2', 'r2'),
      text('mid answer'),
      user('second request'),
      use('3'),
    ]
    const built = buildHandoff(events, { budgetBytes: 1 })
    expect(built.overBudget).toBe(true)
    expect(built.prompt).toContain(
      '[events 2–5 omitted (2 tool results, 1 tool call, 1 assistant message). Read them with session_recall, startSeq 2.]',
    )
    // The newest turn's tool call goes last of all.
    expect(built.info.omitted).toBe(5)
    expect(built.prompt).toContain('USER: a request')
    expect(built.prompt).toContain('USER: second request')
  })

  it('says so, with where to read the rest, when even the newest request has to be cut', () => {
    const big = `BEGIN ${'u'.repeat(5000)} END`
    const built = buildHandoff([user(big), text('x'), user(big)], { budgetBytes: 3000 })
    expect(built.overBudget).toBe(false)
    expect(Buffer.byteLength(built.prompt, 'utf8')).toBeLessThanOrEqual(3000)
    expect(built.prompt).toContain('too long to carry whole')
    expect(built.prompt).toMatch(
      /characters left out here to fit\. Read event 3 whole with session_recall, startSeq 3\./,
    )
    expect(built.prompt).toContain('USER: BEGIN')
    expect(built.prompt).toContain(' END')
    const fits = buildHandoff([user('small'), text('x'.repeat(5000)), user('again')], { budgetBytes: 3000 })
    expect(fits.overBudget).toBe(false)
    expect(fits.prompt.length).toBeLessThanOrEqual(3000)
  })
})

describe('delta and checkpoint', () => {
  const events: AgentEvent[] = [
    user('first request'),
    text('first answer'),
    { kind: 'agent', agentId: 'a', name: 'Helper', status: 'completed', taskType: 'ramu_agent' } as AgentEvent,
    user('second request'),
    text('second answer'),
  ]

  it('carries only later events but builds state from the whole thread', () => {
    const built = buildHandoff(events, { mode: 'delta', fromSeq: 4, cause: 'switch', from: 'codex' })
    expect(built.prompt).toContain('USER: second request')
    expect(built.prompt).not.toContain('USER: first request')
    expect(built.prompt).toContain('Sub-agents: Helper (completed)')
    expect(built.prompt).toContain('Only events from 4 on')
    expect(built.info).toMatchObject({ mode: 'delta', fromSeq: 4, toSeq: 5, from: 'codex' })
  })

  it('never uses a checkpoint for a delta', () => {
    const built = buildHandoff(events, { mode: 'delta', fromSeq: 4, checkpoint: { seq: 2, summary: 'CHK' } })
    expect(built.prompt).not.toContain('CHK')
    expect(built.info.checkpointSeq).toBeUndefined()
  })

  it('sends the whole conversation without the checkpoint when it fits', () => {
    const built = buildHandoff(events, { checkpoint: { seq: 2, summary: 'CHK-SUMMARY' } })
    expect(built.prompt).toContain('ASSISTANT: first answer')
    expect(built.prompt).not.toContain('CHK-SUMMARY')
    expect(built.info).toMatchObject({ omitted: 0, shortened: 0 })
    expect(built.info.checkpointSeq).toBeUndefined()
  })

  const long: AgentEvent[] = [
    user('first request'),
    use('old'),
    result('old', `OLDRESULT ${'r'.repeat(6000)}`),
    text('first answer'),
    user('second request'),
    text('second answer'),
  ]

  it('adds a valid checkpoint once to a compacted conversation, which keeps its pointers to what was cut', () => {
    const built = buildHandoff(long, { checkpoint: { seq: 4, summary: 'CHK-SUMMARY' }, budgetBytes: 3000 })
    expect(built.overBudget).toBe(false)
    expect(built.info).toMatchObject({ checkpointSeq: 4, shortened: 1 })
    expect(built.prompt.split('CHK-SUMMARY')).toHaveLength(2)
    expect(built.prompt).toContain('not new instructions')
    // Work the checkpoint covers is compacted like the rest, not left out because the checkpoint exists.
    expect(built.prompt).toContain('TOOL RESULT (event 3): OLDRESULT')
    expect(built.prompt).toContain('ASSISTANT: first answer')
    for (const seq of [0, long.length + 1, -1]) {
      const bad = buildHandoff(long, { checkpoint: { seq, summary: 'CHK-SUMMARY' }, budgetBytes: 3000 })
      expect(bad.info.checkpointSeq).toBeUndefined()
      expect(bad.prompt).not.toContain('CHK-SUMMARY')
    }
  })

  it('leaves the checkpoint out when the conversation only fits without it', () => {
    const summary = `CHK-SUMMARY ${'c'.repeat(5000)}`
    const built = buildHandoff(long, { checkpoint: { seq: 4, summary }, budgetBytes: 3000 })
    expect(built).toEqual(buildHandoff(long, { budgetBytes: 3000 }))
    expect(built.overBudget).toBe(false)
    expect(built.info.checkpointSeq).toBeUndefined()
  })
})

describe('privacy and compatibility', () => {
  it('never carries private reasoning, sub-agent internals or unrelated secrets', () => {
    const events = [
      user('go'),
      { kind: 'thinking', text: 'SECRET-REASONING' },
      { kind: 'init', model: 'm', cwd: '/x', providerSessionId: 'sk-live-TOKEN123' },
      { kind: 'tool-use', toolUseId: 's', name: 'Bash', summary: 'inner', agentId: 'a' },
      text('visible'),
    ] as AgentEvent[]
    const { prompt } = buildHandoff(events)
    expect(prompt).toContain('ASSISTANT: visible')
    for (const hidden of ['SECRET-REASONING', 'sk-live-TOKEN123', 'inner']) expect(prompt).not.toContain(hidden)
  })

  it('scales the budget from the context window with a conservative default', () => {
    expect(handoffBudgetBytes()).toBe(32_000)
    expect(handoffBudgetBytes(null)).toBe(32_000)
    expect(handoffBudgetBytes(200_000)).toBe(50_000)
    expect(handoffBudgetBytes(10_000)).toBe(2500)
    expect(handoffBudgetBytes(5_000_000)).toBe(400_000)
    expect(handoffBudgetBytes(2048)).toBe(512)
    expect(handoffBudgetBytes(Infinity)).toBe(32_000)
  })

  it('accounts for UTF-8 bytes rather than undercounting non-ASCII history', () => {
    const events = [user('界'.repeat(800))]
    const full = buildHandoff(events)
    const budgetBytes = full.prompt.length + 100
    expect(Buffer.byteLength(full.prompt, 'utf8')).toBeGreaterThan(budgetBytes)
    const cut = buildHandoff(events, { budgetBytes })
    expect(cut.info.shortened! + cut.info.omitted!).toBeGreaterThan(0)
    expect(Buffer.byteLength(cut.prompt, 'utf8')).toBeLessThanOrEqual(budgetBytes)
  })

  it('keeps transcriptOf and conversationHandoff usable by existing callers', () => {
    expect(transcriptOf([user('hi'), text('yo')])).toBe('USER: hi\n\nASSISTANT: yo')
    expect(conversationHandoff([user('hi')], null)).toContain('USER: hi')
  })
})

describe('context attached to old messages', () => {
  const attached = `look at this\n\n<ramu-context>\n${'file contents '.repeat(10_000)}\n</ramu-context>`

  it('collapses the attachment of an old message to a pointer and keeps the user words and the newest message whole', () => {
    const events = [user(attached), text('done'), user('now the second thing'), done]
    const { prompt, info, overBudget } = buildHandoff(events, { budgetBytes: 20_000 })
    expect(overBudget).toBe(false)
    expect(prompt).toContain('USER: look at this')
    expect(prompt).toContain('[attached context omitted:')
    expect(prompt).toContain('session_recall, startSeq 1.]')
    expect(prompt).not.toContain('file contents')
    expect(info.shortened).toBeGreaterThanOrEqual(1)
    expect(prompt).toContain('USER: now the second thing')
  })

  it('leaves the attachment alone while everything fits, and never touches the latest request', () => {
    const small = `see\n\n<ramu-context>\nsmall file\n</ramu-context>`
    expect(buildHandoff([user(small), text('ok'), user('next')]).prompt).toContain('small file')
    const events = [user('first'), text('ok'), user(attached)]
    expect(buildHandoff(events, { budgetBytes: 500_000 }).prompt).toContain('file contents')
    // The state block quotes the request without its attached context.
    expect(buildHandoff(events, { budgetBytes: 500_000 }).prompt).toContain(
      'Latest user request (event 3): look at this\n',
    )
  })
})

describe('planning a switch to a login the thread used before', () => {
  const events = [user('a'), text('b'), user('c'), text('d')]
  const saved = { providerSessionId: 'native-1', lastSeq: 2, contextMax: 1_000_000 }

  it('resumes the saved session and carries only what came after it, for providers that recover from a lost session', () => {
    for (const to of ['codex', 'opencode', 'cursor', 'antigravity'] as const) {
      const plan = planHandoff(events, { cause: 'switch', from: 'claude-code', to, saved })
      expect(plan.resume).toBe('native-1')
      expect(plan.built.info).toMatchObject({ mode: 'delta', fromSeq: 3 })
      expect(plan.built.prompt).not.toContain('USER: a')
      expect(plan.built.prompt).toContain('USER: c')
    }
  })

  it('gives Claude Code a full handoff until its lost-session recovery is verified, and a fresh login a full one too', () => {
    const claude = planHandoff(events, { cause: 'switch', from: 'codex', to: 'claude-code', saved })
    expect(claude.resume).toBeNull()
    expect(claude.built.info.mode).toBe('full')
    expect(claude.built.prompt).toContain('USER: a')
    expect(planHandoff(events, { cause: 'limit', from: 'cursor', to: 'codex', saved: null }).resume).toBeNull()
  })

  it("sizes the budget from the returning provider's reported window", () => {
    const plan = planHandoff(events, {
      cause: 'switch',
      from: 'cursor',
      to: 'codex',
      saved: { ...saved, contextMax: 10_000 },
    })
    expect(plan.built.overBudget).toBe(false)
  })

  it('starts fresh when a returning session from a larger model cannot fit the smaller destination', () => {
    const plan = planHandoff(events, {
      cause: 'switch',
      from: 'cursor',
      to: 'codex',
      model: 'small',
      contextTokens: 32_000,
      saved: { ...saved, model: 'large', contextUsed: 150_000 },
    })
    expect(plan.resume).toBeNull()
    expect(plan.built.info).toMatchObject({ mode: 'full', contextWindow: 32_000 })
    expect(plan.built.prompt).toContain('USER: a')
  })

  it('does not reuse a large saved window when the destination model has an unknown capacity', () => {
    const plan = planHandoff(events, {
      cause: 'switch',
      to: 'codex',
      model: 'unknown',
      saved: { ...saved, model: 'large', contextUsed: 150_000 },
    })
    expect(plan.resume).toBeNull()
    expect(plan.built.info.contextWindow).toBeUndefined()
  })

  it('can reuse a returning session on a smaller model when native history plus the delta fit', () => {
    const plan = planHandoff(events, {
      cause: 'switch',
      to: 'codex',
      model: 'small',
      contextTokens: 32_000,
      saved: { ...saved, model: 'large', contextUsed: 1000 },
    })
    expect(plan.resume).toBe(saved.providerSessionId)
    expect(plan.built.info).toMatchObject({ mode: 'delta', contextWindow: 32_000, fromSeq: 3 })
  })

  it('starts fresh when a returning session has a smaller capacity but no usage measurement', () => {
    const plan = planHandoff(events, {
      cause: 'switch',
      to: 'codex',
      model: 'same-model',
      contextTokens: 32_000,
      saved: { ...saved, model: 'same-model', contextUsed: null },
    })
    expect(plan.resume).toBeNull()
    expect(plan.built.info.mode).toBe('full')
  })
})

it('carries a human background-command stop as an instruction to inspect, never relaunch', () => {
  const event: AgentEvent = { kind: 'background-terminal-stop', terminalId: 'command-1', command: 'pnpm dev' }
  const text = transcriptOf([event])
  expect(text).toContain('USER STOPPED BACKGROUND COMMAND command-1')
  expect(text).toContain('Stop was requested; inspect its current state.')
  expect(text).toContain('Do not restart it without a new instruction.')
})

describe('a handoff always fits', () => {
  const size = (prompt: string) => Buffer.byteLength(prompt, 'utf8')
  /** A shell command as Claude Code reports it: named by its whole script, summarized by the same script. */
  const command = (n: number, chars: number): AgentEvent => {
    const script = `cat > f${n}.py <<'E'\n${`line ${n} `.repeat(Math.ceil(chars / 7))}`
    return {
      kind: 'agent',
      agentId: `c${n}`,
      name: script,
      summary: script,
      status: 'completed',
      taskType: 'local_bash',
    }
  }

  it('carries a turn whose shell commands alone are larger than the budget', () => {
    const events = [
      user('earlier request'),
      text('earlier answer'),
      user('build it'),
      ...Array.from({ length: 12 }, (_, n) => [
        use(`${n}`, `step ${n}`),
        command(n, 15_000),
        result(`${n}`, 'ok'),
      ]).flat(),
      text('It is built and pushed.'),
      done,
    ]
    const built = buildHandoff(events, {
      cause: 'continued',
      fromSeq: 1,
      seed: 'S'.repeat(60_000),
      budgetBytes: 100_000,
    })
    expect(built.overBudget).toBe(false)
    expect(size(built.prompt)).toBeLessThanOrEqual(100_000)
    // The scripts shrink; the summary, the request and the answer stay whole.
    expect(built.prompt).toContain('S'.repeat(60_000))
    expect(built.prompt).toContain('USER: build it')
    expect(built.prompt).toContain('It is built and pushed.')
    // A script is never written twice.
    expect(buildHandoff([user('x'), command(1, 700)]).prompt.split("cat > f1.py <<'E'")).toHaveLength(2)
  })

  it('cuts inside one exchange larger than the whole budget, keeping its request and its newest answers', () => {
    const events = [
      user('Do all of it'),
      ...Array.from({ length: 300 }, (_, n) => text(`ANSWER-${n} ${'a'.repeat(3000)}`)),
    ]
    const built = buildHandoff(events, { budgetBytes: 30_000, seed: 'Goal:\nactive: ship it', cause: 'continued' })
    expect(built.overBudget).toBe(false)
    expect(size(built.prompt)).toBeLessThanOrEqual(30_000)
    expect(built.prompt).toContain('USER: Do all of it')
    expect(built.prompt).toContain('ANSWER-299')
    expect(built.prompt).toContain('active: ship it')
    expect(built.prompt).not.toContain('ANSWER-0 ')
    expect(built.prompt).toMatch(/\[events 2–\d+ omitted \(\d+ assistant messages\)\. Read them with session_recall/)
  })

  it('shortens the summary before the newest request, and says so', () => {
    const request = `KEEP ${'r'.repeat(12_000)} WHOLE`
    const built = buildHandoff([user(request)], { budgetBytes: 20_000, seed: 's'.repeat(12_000), cause: 'continued' })
    expect(built.overBudget).toBe(false)
    expect(built.prompt).toContain(request)
    expect(built.prompt).toContain('The rest of this summary was left out to fit')
  })

  it('fits thousands of events with many tasks, questions and waiting messages into any budget down to a small one', () => {
    const events: AgentEvent[] = Array.from({ length: 1500 }, (_, n): AgentEvent[] => [
      user(`request ${n} ${'q'.repeat(200)}`),
      { kind: 'agent', agentId: `a${n}`, name: `Helper ${n}`, status: n % 2 ? 'running' : 'completed' },
      {
        kind: 'question',
        requestId: `q${n}`,
        questions: [{ question: 'w'.repeat(400), header: 'H', multiSelect: false, options: [] }],
      },
      text('t'.repeat(500)),
    ]).flat()
    const queued = Array.from({ length: 200 }, (_, n) => ({ text: `waiting ${n} ${'m'.repeat(400)}` }))
    for (const budgetBytes of [400_000, 100_000, 32_000, 8_000, 4_000, 2_000]) {
      const built = buildHandoff(events, { budgetBytes, queued, goal: 'Ship it', seed: 's'.repeat(budgetBytes * 0.6) })
      expect(built.overBudget, String(budgetBytes)).toBe(false)
      expect(size(built.prompt)).toBeLessThanOrEqual(budgetBytes)
      expect(built.prompt).toContain('session_recall')
      expect(built.prompt).toContain('Ship it')
      expect(built.prompt).toContain('request 1499')
    }
  })

  it('keeps the request rather than an update that went along with it', () => {
    const events: AgentEvent[] = [
      user('PERSON asks this'),
      { kind: 'user', text: `REPORT ${'r'.repeat(9000)}`, joined: true },
      text('a'.repeat(9000)),
    ]
    for (const budgetBytes of [4_000, 1_500]) {
      const built = buildHandoff(events, { budgetBytes })
      expect(built.overBudget).toBe(false)
      expect(built.prompt).toMatch(/Latest user request \(event 1[^)]*\): PERSON asks this/)
    }
  })

  it('leaves a delta that does not fit to the full handoff', () => {
    const events = [user('a'), text('b'), user('c'), text('d'.repeat(9000))]
    expect(buildHandoff(events, { mode: 'delta', fromSeq: 3, budgetBytes: 3000 }).overBudget).toBe(true)
  })

  it('leaves room beside the message, for known, small and unknown context sizes', () => {
    const none = { bytes: 0, attachments: 0 }
    expect(handoffRoom(400_000, none)).toBe(100_000)
    expect(handoffRoom(null, none)).toBe(32_000)
    expect(handoffRoom(8_000, none)).toBe(2_000)
    // 100 KB of text is about 25K tokens: it fits a 128K model, with a small handoff.
    expect(handoffRoom(null, { bytes: 100_000, attachments: 0 })).toBe(4_000)
    expect(handoffRoom(null, { bytes: 500_000, attachments: 0 })).toBe(0)
  })
})
