import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule, sharedModule } from './tsModule.mjs'
import { RESUME_PROMPT } from '@ramu/shared/chat/visibleMessage'

const { transcript } = appModule('runtime/transcript.ts')
const { buildTranscript, threadFacts, withItems } = appModule('runtime/transcriptBuild.ts')
const { turnStartedAt, turnSteps } = sharedModule('chat/agentActivity.ts')
const { awaitedCommands, runningCommands } = sharedModule('chat/helperPresentation.ts')
const { inputSummary } = sharedModule('chat/inputSummary.ts')

/** A thread as the store holds it: rows by sequence number, and the numbers written since the last build. */
function thread() {
  const rows = new Map()
  let written = new Set()
  let build
  let seq = 0
  let incremental = 0
  let builds = 0
  return {
    rows,
    get seq() {
      return seq
    },
    add(event) {
      seq++
      rows.set(seq, event)
      written?.add(seq)
      return seq
    },
    put(at, event) {
      rows.set(at, event)
      written?.add(at)
    },
    /** A change the store cannot describe (a rewind, a read again): the next build reads everything. */
    unknown() {
      written = undefined
    },
    build(completeBlocksOnly = false) {
      const before = build
      build = buildTranscript(build, rows, written, completeBlocksOnly)
      written = new Set()
      builds++
      // A full build makes every row anew; a build that kept the earlier rows has the same first row.
      if (before && build.items.length && before.items[0] === build.items[0] && build.items[0].kind !== 'tool')
        incremental++
      return build
    },
    /** The store keeps the rows it shared with the screen; the next build starts from those. */
    adopt(items) {
      build = withItems(build, items)
    },
    get stats() {
      return { builds, incremental }
    },
    full(completeBlocksOnly = false) {
      const ordered = [...rows.entries()].sort((a, b) => a[0] - b[0])
      return transcript(
        ordered.map((entry) => entry[1]),
        ordered.map((entry) => entry[0]),
        completeBlocksOnly,
      )
    },
    events() {
      return [...rows.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1])
    },
  }
}

function assertSame(t, completeBlocksOnly, label) {
  const build = t.build(completeBlocksOnly)
  assert.deepEqual(build.items, t.full(completeBlocksOnly), label)
  const events = t.events()
  const { facts } = threadFacts(build, 's1')
  assert.deepEqual(
    facts,
    {
      turnStartedAt: turnStartedAt(events),
      steps: turnSteps(events),
      inputSummary: inputSummary(events, 's1'),
      commands: runningCommands(events),
      awaited: awaitedCommands(events),
    },
    `${label} (facts)`,
  )
  return build
}

/** A small seeded generator, so a failing sequence can be replayed. */
function random(seed) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

const REPORT = (name) => `[Sub-agent "${name}" finished]\nAll done.`

/**
 * One live step of a thread, of the kinds a long thread and an orchestrator see most. With `turnLocal` it leaves out
 * the kinds that change rows of earlier turns (helpers, goals, requests, limits, edits and rewinds), so most builds
 * rebuild only the last turns.
 */
function step(t, pick, clock, turnLocal) {
  const u = pick()
  const r = !turnLocal ? u : u * 0.83 < 0.68 ? u * 0.83 : u * 0.83 + 0.17
  const at = pick() < 0.1 ? undefined : (clock.now += 1_000 + Math.floor(pick() * 120_000))
  const timed = (event) => (at === undefined ? event : { ...event, at })
  if (r < 0.08) {
    t.add(timed({ kind: 'user', text: `do ${t.seq}` }))
    t.add(timed({ kind: 'state', state: 'running' }))
  } else if (r < 0.12) t.add(timed({ kind: 'user', text: REPORT(`helper ${t.seq}`) }))
  else if (r < 0.16)
    t.add(
      timed({
        kind: 'user',
        text: `report ${t.seq}`,
        from: { kind: 'thread-report', taskId: `task-${t.seq}`, title: 'Other', outcome: 'completed' },
      }),
    )
  else if (r < 0.18)
    t.add(timed({ kind: 'user', text: `checks passed`, from: { kind: 'ramu', title: 'Checks', continues: true } }))
  else if (r < 0.2) t.add(timed({ kind: 'user', text: `also ${t.seq}`, steered: true }))
  else if (r < 0.3) {
    // Streamed text: the block grows in place under one sequence number.
    const at0 = t.add(timed({ kind: 'text', text: 'Work' }))
    for (let n = 1; n < 1 + Math.floor(pick() * 3); n++)
      t.put(at0, timed({ kind: 'text', text: `Work ${'more '.repeat(n)}` }))
  } else if (r < 0.34) t.add(timed({ kind: 'thinking', text: `hmm ${t.seq}` }))
  else if (r < 0.48) {
    const id = `tool-${t.seq}`
    t.add(
      timed({
        kind: 'tool-use',
        toolUseId: id,
        name: 'Bash',
        title: `ls ${t.seq}`,
        summary: 'ls',
        toolKind: 'execute',
      }),
    )
    if (pick() < 0.8) t.add(timed({ kind: 'tool-result', toolUseId: id, summary: 'ok', isError: pick() < 0.1 }))
  } else if (r < 0.52) t.add(timed({ kind: 'queue', messages: [] }))
  else if (r < 0.56) {
    t.add(timed({ kind: 'compaction', state: 'started' }))
    if (pick() < 0.7) t.add(timed({ kind: 'compaction', state: 'completed', automatic: true }))
  } else if (r < 0.58) t.add(timed({ kind: 'error', message: 'Provider overloaded' }))
  else if (r < 0.68) {
    const stop = pick()
    t.add(
      timed(
        stop < 0.08
          ? { kind: 'result', isError: true, text: 'Work' }
          : stop < 0.14
            ? { kind: 'result', isError: false, text: 'interrupted' }
            : { kind: 'result', isError: false, text: '', costUsd: null },
      ),
    )
    if (pick() < 0.7) t.add(timed({ kind: 'state', state: 'idle' }))
  } else if (r < 0.72) {
    // A sub-agent started by a call, with its own lane of events.
    const id = `task-${t.seq}`
    t.add(
      timed({ kind: 'tool-use', toolUseId: id, name: 'Task', title: 'Explore', summary: 'Explore', toolKind: 'other' }),
    )
    t.add(
      timed({ kind: 'agent', agentId: id, toolUseId: id, name: 'Explore', status: 'running', startedAt: clock.now }),
    )
    t.add(timed({ kind: 'text', text: 'helper says', agentId: id }))
    if (pick() < 0.6)
      t.add(
        timed({ kind: 'agent', agentId: id, toolUseId: id, name: 'Explore', status: 'completed', endedAt: clock.now }),
      )
  } else if (r < 0.74)
    t.add(
      timed({
        kind: 'goal',
        goal: { id: 'g1', objective: 'Ship', status: pick() < 0.5 ? 'active' : 'completed', turns: 1 },
      }),
    )
  else if (r < 0.77) {
    const id = `req-${t.seq}`
    t.add(timed({ kind: 'permission-request', requestId: id, toolName: 'Bash', title: 'Run', detail: 'rm' }))
    if (pick() < 0.6) t.add(timed({ kind: 'request-resolved', requestId: id, outcome: 'allowed' }))
  } else if (r < 0.79) t.add(timed({ kind: 'provider-wait', retryAt: clock.now + 60_000 }))
  else if (r < 0.81) {
    // A background command the agent waits on, which the thread's clock and status read.
    const id = `cmd-${t.seq}`
    t.add(
      timed({
        kind: 'agent',
        agentId: id,
        name: 'tests',
        taskType: 'local_bash',
        background: true,
        awaited: true,
        status: 'running',
      }),
    )
  } else if (r < 0.84 && t.seq > 2) {
    // An earlier row rewritten in place.
    const target = 1 + Math.floor(pick() * (t.seq - 1))
    if (t.rows.has(target)) t.put(target, timed({ kind: 'text', text: `edited ${target}` }))
  } else if (r < 0.85 && t.seq > 4) {
    // A rewind removes the turns from a message on.
    const from = Math.max(1, t.seq - Math.floor(pick() * 20))
    for (const key of [...t.rows.keys()]) if (key >= from) t.rows.delete(key)
    t.unknown()
  } else if (r < 0.9) t.add(timed({ kind: 'plan', entries: [{ content: 'a', status: 'completed' }] }))
  else {
    t.add(timed({ kind: 'text', text: 'Done.' }))
    t.add(timed({ kind: 'result', isError: false, text: '', costUsd: null }))
  }
}

/** Builds a thread step by step, checking each build against building every event, and says how many kept rows. */
function replay(seed, steps, turnLocal) {
  const pick = random(seed)
  const clock = { now: 1_000_000 }
  const t = thread()
  let running = false
  for (let n = 0; n < steps; n++) {
    for (let k = 0; k < 1 + Math.floor(pick() * 3); k++) step(t, pick, clock, turnLocal)
    // The thread starts and stops now and then, which changes which text blocks are shown.
    if (pick() < 0.1) running = !running
    const build = assertSame(t, running, `seed ${seed}, step ${n}`)
    // Half the time the store shares rows with the previous ones it held; the next build starts from those.
    if (pick() < 0.5) t.adopt(build.items.map((item) => ({ ...item })))
  }
  return t.stats
}

test('building as events arrive gives the rows of building them all, whatever arrives', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) replay(seed, 220, false)
})

test('turns that only add to themselves are rebuilt alone, with the same rows', () => {
  let kept = 0
  let builds = 0
  for (const seed of [11, 12, 13, 14, 15, 16]) {
    const stats = replay(seed, 300, true)
    kept += stats.incremental
    builds += stats.builds
  }
  assert.ok(kept > builds / 2, `${kept} of ${builds} builds kept the earlier rows`)
})

/** A long, plain thread: a turn is a message, steps with tools, an answer and its result. */
function plainTurn(t, at, n) {
  t.add({ kind: 'user', text: `do ${n}`, at: at() })
  t.add({ kind: 'state', state: 'running', at: at() })
  for (let k = 0; k < 4; k++) {
    const id = `t${n}-${k}`
    t.add({ kind: 'text', text: `step ${k}`, at: at() })
    t.add({
      kind: 'tool-use',
      toolUseId: id,
      name: 'Bash',
      title: `ls ${k}`,
      summary: 'ls',
      toolKind: 'execute',
      at: at(),
    })
    t.add({ kind: 'tool-result', toolUseId: id, summary: 'ok', isError: false, at: at() })
  }
  t.add({ kind: 'text', text: `done ${n}`, at: at() })
  t.add({ kind: 'result', isError: false, text: '', costUsd: null, at: at() })
  t.add({ kind: 'state', state: 'idle', at: at() })
}

test('live steps of a long thread rebuild only its last turns', () => {
  let now = 0
  const at = () => (now += 1_000)
  const t = thread()
  for (let n = 0; n < 40; n++) plainTurn(t, at, n)
  assertSame(t, false, 'opened')
  t.add({ kind: 'user', text: 'next', at: at() })
  t.add({ kind: 'state', state: 'running', at: at() })
  assertSame(t, true, 'next message')
  for (let k = 0; k < 30; k++) {
    const id = `live-${k}`
    const block = t.add({ kind: 'text', text: 'Look', at: at() })
    t.put(block, { kind: 'text', text: 'Looking into it', at: at() })
    t.add({ kind: 'tool-use', toolUseId: id, name: 'Bash', title: 'ls', summary: 'ls', toolKind: 'execute', at: at() })
    assertSame(t, true, `call ${k}`)
    t.add({ kind: 'tool-result', toolUseId: id, summary: 'ok', isError: false, at: at() })
    t.add({ kind: 'queue', messages: [] })
    t.add({
      kind: 'user',
      text: `report ${k}`,
      from: { kind: 'thread-report', taskId: `task-${k}`, title: 'Other', outcome: 'completed' },
      at: at(),
    })
    assertSame(t, true, `report ${k}`)
  }
  t.add({ kind: 'result', isError: false, text: '', costUsd: null, at: at() })
  assertSame(t, false, 'finished')
  const { builds, incremental } = t.stats
  assert.ok(incremental >= builds - 3, `${incremental} of ${builds} builds kept the earlier rows`)
})

test('a change before the rebuilt turns, a rewind or a sub-agent reads the whole thread again', () => {
  let now = 0
  const at = () => (now += 1_000)
  const t = thread()
  for (let n = 0; n < 6; n++) plainTurn(t, at, n)
  assertSame(t, false, 'opened')
  // An earlier reply edited in place.
  t.put(3, { kind: 'text', text: 'rewritten', at: 3_000 })
  assertSame(t, false, 'rewritten')
  // A request answered later updates its earlier row.
  t.add({ kind: 'user', text: 'go', at: at() })
  t.add({ kind: 'permission-request', requestId: 'p1', toolName: 'Bash', title: 'Run', detail: 'rm', at: at() })
  assertSame(t, true, 'asked')
  t.add({ kind: 'result', isError: false, text: '', costUsd: null, at: at() })
  plainTurn(t, at, 7)
  assertSame(t, false, 'more turns')
  t.add({ kind: 'request-resolved', requestId: 'p1', outcome: 'denied', at: at() })
  assertSame(t, false, 'answered late')
  // A result answering a call from an earlier turn.
  t.add({ kind: 'tool-result', toolUseId: 't1-1', summary: 'late', isError: true, at: at() })
  assertSame(t, false, 'late result')
  for (const key of [...t.rows.keys()]) if (key > 40) t.rows.delete(key)
  t.unknown()
  assertSame(t, false, 'rewound')
  t.add({ kind: 'agent', agentId: 'h1', name: 'Explore', status: 'running', at: at() })
  assertSame(t, true, 'helper')
  t.add({ kind: 'agent', agentId: 'h1', name: 'Explore', status: 'completed', endedAt: now, at: at() })
  assertSame(t, false, 'helper done')
})

test('a result for a call from an earlier turn changes that turn’s row', () => {
  let now = 0
  const at = () => (now += 1_000)
  const t = thread()
  for (let n = 0; n < 3; n++) plainTurn(t, at, n)
  // A call whose result never came reads as done once the agent moved on.
  t.add({ kind: 'user', text: 'go', at: at() })
  t.add({
    kind: 'tool-use',
    toolUseId: 'lost',
    name: 'Bash',
    title: 'ls',
    summary: 'ls',
    toolKind: 'execute',
    at: at(),
  })
  t.add({ kind: 'text', text: 'moving on', at: at() })
  t.add({ kind: 'result', isError: false, text: '', costUsd: null, at: at() })
  plainTurn(t, at, 4)
  assertSame(t, false, 'opened')
  t.add({ kind: 'user', text: 'next', at: at() })
  assertSame(t, true, 'next')
  t.add({ kind: 'tool-result', toolUseId: 'lost', summary: 'failed late', isError: true, at: at() })
  assertSame(t, true, 'late result')
})

test('a failed result that repeats a reply from before the rebuilt turns still hides that reply', () => {
  let now = 0
  const at = () => (now += 1_000)
  const t = thread()
  for (let n = 0; n < 3; n++) plainTurn(t, at, n)
  t.add({ kind: 'user', text: 'go', at: at() })
  t.add({ kind: 'text', text: 'Your plan does not include this model.', at: at() })
  t.add({ kind: 'result', isError: false, text: '', costUsd: null, at: at() })
  // Work picked up again without a message or a reply between.
  t.add({ kind: 'thinking', text: 'retrying', at: at() })
  assertSame(t, true, 'retrying')
  t.add({ kind: 'result', isError: true, text: 'Your plan does not include this model.', at: at() })
  const failed = assertSame(t, true, 'failed')
  assert.equal(failed.items.filter((item) => item.text === 'Your plan does not include this model.').length, 0)
})

test('Try again after a failure builds the same rows a piece at a time', () => {
  let now = 0
  const at = () => (now += 1_000)
  const t = thread()
  for (let n = 0; n < 3; n++) plainTurn(t, at, n)
  t.add({ kind: 'user', text: 'go', at: at() })
  for (let n = 0; n < 3; n++) {
    t.add({ kind: 'result', isError: true, text: 'Location not found', costUsd: null, at: at() })
    assertSame(t, true, `failed ${n}`)
    t.add({ kind: 'state', state: 'failed', at: at() })
    assertSame(t, true, `state ${n}`)
    t.add({ kind: 'user', text: RESUME_PROMPT, at: at() })
    assertSame(t, true, `retry ${n}`)
  }
  plainTurn(t, at, 9)
  assertSame(t, true, 'went on')
})

test('a helper that ended after the last message keeps the work it reported on in the same turn', () => {
  const t = thread()
  // Recorded before the message, with an end later than the result after it.
  t.add({
    kind: 'agent',
    agentId: 'h1',
    name: 'Explore',
    status: 'completed',
    startedAt: 1_000,
    endedAt: 400_000,
    at: 2_000,
  })
  t.add({ kind: 'user', text: 'go', at: 10_000 })
  t.add({ kind: 'text', text: 'started it', at: 20_000 })
  t.add({ kind: 'result', isError: false, text: '', costUsd: null, at: 30_000 })
  // Eleven minutes after the result, but within ten of the helper's end: it continues the turn.
  t.add({
    kind: 'user',
    text: 'report',
    from: { kind: 'thread-report', taskId: 'other', title: 'Other', outcome: 'completed' },
    at: 30_000 + 11 * 60_000,
  })
  t.add({ kind: 'text', text: 'read the report', at: 30_000 + 12 * 60_000 })
  const build = assertSame(t, true, 'reported')
  assert.equal(threadFacts(build, 's1').facts.turnStartedAt, 10_000)
})

/** A thread of `turns` finished turns and one at work, with `append`, which adds a call and its result and builds. */
function liveThread(turns, wrap = (event) => event) {
  let now = 0
  const at = () => (now += 1_000)
  const t = thread()
  const add = t.add
  t.add = (event) => add(wrap(event))
  for (let n = 0; n < turns; n++) plainTurn(t, at, n)
  t.build()
  t.add({ kind: 'user', text: 'next', at: at() })
  t.build(true)
  let k = 0
  const append = () => {
    const id = `live-${k++}`
    t.add({ kind: 'tool-use', toolUseId: id, name: 'Bash', title: 'ls', summary: 'ls', toolKind: 'execute', at: at() })
    t.add({ kind: 'tool-result', toolUseId: id, summary: 'ok', isError: false, at: at() })
    t.build(true)
  }
  // Warm up.
  for (let n = 0; n < 5; n++) append()
  return { t, append }
}

const timed = (run) => {
  const started = performance.now()
  run()
  return performance.now() - started
}

test('appending to a long thread costs its new turns, not its length', () => {
  // Counted rather than timed, since one pause of a busy machine outweighs many appends: every event notes its reads.
  const read = new Set()
  const watched = (event) => new Proxy(event, { get: (target, key) => (read.add(target), target[key]) })
  const measure = (turns) => {
    const { t, append } = liveThread(turns, watched)
    let most = 0
    for (let n = 0; n < 20; n++) {
      read.clear()
      append()
      most = Math.max(most, read.size)
    }
    return { events: t.rows.size, most }
  }
  const small = measure(60)
  const large = measure(300)
  // 5,000 events: an append reads the turn at work, as many events as on a thread a fifth the size.
  assert.ok(large.events >= 5_000, `${large.events} events`)
  assert.ok(small.most > 0 && small.most < 100, `an append read ${small.most} events`)
  assert.equal(large.most, small.most, `an append read ${large.most} events of ${large.events}`)

  // Work on the rows reads no event, so time bounds it too: a median append and the fastest full build, which a pause
  // cannot move.
  const { t, append } = liveThread(300)
  const appendMs = Array.from({ length: 21 }, () => timed(append)).sort((a, b) => a - b)[10]
  const fullMs = Math.min(...Array.from({ length: 5 }, () => timed(() => t.full(true))))
  assert.ok(appendMs < fullMs / 4, `append ${appendMs.toFixed(3)}ms, full ${fullMs.toFixed(3)}ms`)
})

test('rewriting the event that decided whether the turn before carried on rebuilds that turn too', () => {
  const t = thread()
  t.add({ kind: 'user', text: 'go', at: 1_000 })
  t.add({ kind: 'text', text: 'done', at: 2_000 })
  t.add({ kind: 'result', isError: false, text: '', costUsd: null, at: 3_000 })
  // Work picked up within minutes carries the turn on.
  const picked = t.add({ kind: 'thinking', text: 'more', at: 4_000 })
  assertSame(t, true, 'opened')
  // The same place now holds a message steered in, which decides nothing about the turn before.
  t.put(picked, { kind: 'user', text: 'actually', steered: true, at: 4_000 })
  assertSame(t, true, 'rewritten')
})

/** How many turns a build read again: those from the first event it rebuilt, a part-turn counting as one. */
function rebuiltTurns(build) {
  const { events, rebuiltFrom } = build
  if (rebuiltFrom >= events.length) return 0
  let turns = events[rebuiltFrom].kind === 'user' && !events[rebuiltFrom].agentId ? 0 : 1
  for (let at = rebuiltFrom; at < events.length; at++)
    if (events[at].kind === 'user' && !events[at].agentId && !events[at].steered) turns++
  return turns
}

/**
 * A recorded orchestrator thread: plain turns, then turns whose agent starts sub-agents that stream text, call tools,
 * send progress and hand back reports, while one background helper started turns earlier keeps working. Each entry is
 * one live update: `add` appends, `put` rewrites the event at a sequence number in place.
 */
function subAgentStream() {
  let now = 0
  const at = () => (now += 1_000)
  const updates = []
  let seq = 0
  const add = (event) => {
    seq++
    updates.push({ seq, event: { ...event, at: at() } })
    return seq
  }
  const put = (target, event) => updates.push({ seq: target, event: { ...event, at: at() } })
  const record = (agentId, fields) =>
    add({
      kind: 'agent',
      agentId,
      toolUseId: `call-${agentId}`,
      name: `Helper ${agentId}`,
      agentType: 'Explore',
      ...fields,
    })
  const helperWork = (agentId, n) => {
    const block = add({ kind: 'text', text: 'Read', agentId })
    put(block, { kind: 'text', text: `Reading file ${n}`, agentId })
    put(block, { kind: 'text', text: `Reading file ${n} and its tests`, agentId })
    add({ kind: 'thinking', text: 'which one', agentId })
    add({
      kind: 'tool-use',
      toolUseId: `${agentId}-t${n}`,
      name: 'Read',
      title: 'Read a.ts',
      toolKind: 'read',
      agentId,
    })
    add({ kind: 'tool-result', toolUseId: `${agentId}-t${n}`, summary: 'ok', isError: false, agentId })
    record(agentId, { status: 'running', startedAt: 1, tokens: 100 * n, toolUses: n })
  }
  const userTurn = (n) => {
    add({ kind: 'user', text: `do ${n}` })
    add({ kind: 'state', state: 'running' })
    add({ kind: 'text', text: `on it ${n}` })
  }
  const endTurn = (n) => {
    add({ kind: 'text', text: `done ${n}` })
    add({ kind: 'result', isError: false, text: '', costUsd: null })
    add({ kind: 'state', state: 'idle' })
  }
  for (let n = 0; n < 30; n++) {
    userTurn(n)
    for (let k = 0; k < 4; k++) {
      add({ kind: 'tool-use', toolUseId: `p${n}-${k}`, name: 'Bash', title: 'ls', summary: 'ls', toolKind: 'execute' })
      add({ kind: 'tool-result', toolUseId: `p${n}-${k}`, summary: 'ok', isError: false })
    }
    endTurn(n)
  }
  // A background helper that outlives its turn.
  userTurn(30)
  add({ kind: 'tool-use', toolUseId: 'call-bg', name: 'Agent', title: 'Watch', summary: 'Agent', toolKind: 'other' })
  record('bg', { status: 'running', background: true, startedAt: now })
  add({ kind: 'tool-result', toolUseId: 'call-bg', summary: 'started', isError: false })
  helperWork('bg', 1)
  endTurn(30)
  for (let n = 31; n < 34; n++) {
    userTurn(n)
    const helpers = [`h${n}a`, `h${n}b`]
    for (const id of helpers) {
      add({ kind: 'tool-use', toolUseId: `call-${id}`, name: 'Agent', title: id, summary: 'Agent', toolKind: 'other' })
      record(id, { status: 'running', startedAt: now })
    }
    for (let k = 1; k < 4; k++) {
      for (const id of helpers) helperWork(id, k)
      helperWork('bg', n * 10 + k)
    }
    for (const id of helpers) {
      add({
        kind: 'tool-use',
        toolUseId: `${id}-handback`,
        name: 'SubagentHandback',
        input: JSON.stringify({ message: `Report from ${id}` }),
        title: 'Hand back',
        toolKind: 'other',
        agentId: id,
      })
      record(id, {
        status: 'completed',
        startedAt: 1,
        endedAt: now,
        summary: "This agent's report was delivered to you as a message from it.",
      })
      add({ kind: 'tool-result', toolUseId: `call-${id}`, summary: 'finished', isError: false })
    }
    endTurn(n)
  }
  helperWork('bg', 99)
  record('bg', { status: 'completed', background: true, startedAt: 1, endedAt: now, summary: 'Watched.' })
  userTurn(34)
  endTurn(34)
  return updates
}

test('a thread with sub-agents builds as each event arrives the rows of building them all, rebuilding only what changed', () => {
  const t = thread()
  const counts = []
  for (const { seq, event } of subAgentStream()) {
    if (t.rows.has(seq)) t.put(seq, event)
    else assert.equal(t.add(event), seq)
    const build = assertSame(t, true, `seq ${seq} (${event.kind})`)
    const total = build.events.filter((e) => e.kind === 'user' && !e.agentId).length
    counts.push({ seq, event, total, turns: rebuiltTurns(build), all: build.rebuiltFrom === 0 })
  }
  const helperUpdates = counts.filter(({ event }) => event.agentId && !(event.kind === 'agent' && event.endedAt))
  const launches = new Set()
  const later = helperUpdates.filter(({ event }) => {
    if (event.kind !== 'agent') return true
    if (launches.has(event.agentId)) return true
    launches.add(event.agentId)
    return false
  })
  // An update inside a sub-agent replaces its row alone; its first record rebuilds the turn it started in.
  assert.ok(later.length > 100, `${later.length} helper updates`)
  for (const { event, turns } of later)
    assert.equal(turns, 0, `${event.kind} of ${event.agentId} rebuilt ${turns} turns`)
  // The thread's own events rebuild the turns after the cut, a short stretch of a long thread.
  const own = counts.filter(({ event, all, total }) => !event.agentId && !all && total >= 20)
  assert.ok(own.length > 50, `${own.length} updates of the thread's own`)
  // The rebuilt part is the turn at work plus up to a few dozen events before it, whatever the thread's length.
  for (const { seq, turns, total } of own) assert.ok(turns <= 6, `seq ${seq} rebuilt ${turns} of ${total} turns`)
  // A whole build comes only for a helper's end, which can carry an earlier turn on, and until a turn after it ends.
  const whole = counts.filter(({ all, total }) => all && total >= 20)
  const ends = counts.filter(({ event }) => event.kind === 'agent' && event.endedAt !== undefined)
  assert.ok(
    whole.length <= ends.length + 8,
    `${whole.length} whole builds: ${whole.map(({ seq, event }) => `${seq} ${event.kind}`).join(', ')}`,
  )
})

/** A thread whose turns start helpers at random, with their updates arriving interleaved with the thread's own. */
function helperReplay(seed, steps) {
  const pick = random(seed)
  const clock = { now: 1_000_000 }
  const t = thread()
  const running = []
  let n = 0
  let turnOpen = false
  const at = () => (pick() < 0.1 ? undefined : (clock.now += 1_000 + Math.floor(pick() * 60_000)))
  const timed = (event) => {
    const when = at()
    return when === undefined ? event : { ...event, at: when }
  }
  const counts = { helper: 0, kept: 0 }
  for (let s = 0; s < steps; s++) {
    const r = pick()
    let helperOnly = false
    if (!turnOpen && r < 0.3) {
      t.add(timed({ kind: 'user', text: `do ${n++}` }))
      turnOpen = true
    } else if (turnOpen && r < 0.4) {
      const id = `h${t.seq}`
      t.add(
        timed({
          kind: 'tool-use',
          toolUseId: `call-${id}`,
          name: 'Agent',
          title: id,
          summary: 'Agent',
          toolKind: 'other',
        }),
      )
      t.add(
        timed({
          kind: 'agent',
          agentId: id,
          toolUseId: `call-${id}`,
          name: id,
          status: 'running',
          background: pick() < 0.3,
          startedAt: clock.now,
        }),
      )
      running.push(id)
    } else if (running.length && r < 0.8) {
      helperOnly = true
      const id = running[Math.floor(pick() * running.length)]
      const u = pick()
      if (u < 0.35) {
        const block = t.add(timed({ kind: 'text', text: 'w', agentId: id }))
        if (pick() < 0.5) t.put(block, timed({ kind: 'text', text: `work ${block}`, agentId: id }))
      } else if (u < 0.55) {
        t.add(
          timed({
            kind: 'tool-use',
            toolUseId: `${id}-${t.seq}`,
            name: 'Read',
            title: 'r',
            toolKind: 'read',
            agentId: id,
          }),
        )
        t.add(
          timed({ kind: 'tool-result', toolUseId: `${id}-${t.seq - 1}`, summary: 'ok', isError: false, agentId: id }),
        )
      } else if (u < 0.65) t.add(timed({ kind: 'error', message: 'oops', agentId: id }))
      else if (u < 0.85)
        t.add(
          timed({ kind: 'agent', agentId: id, toolUseId: `call-${id}`, name: id, status: 'running', tokens: t.seq }),
        )
      else {
        helperOnly = false
        t.add(
          timed({
            kind: 'agent',
            agentId: id,
            toolUseId: `call-${id}`,
            name: id,
            status: 'completed',
            endedAt: clock.now,
            summary: 'Done',
          }),
        )
        running.splice(running.indexOf(id), 1)
      }
    } else if (turnOpen && r < 0.9) {
      t.add(timed({ kind: 'text', text: `step ${t.seq}` }))
    } else if (turnOpen) {
      t.add(timed({ kind: 'result', isError: false, text: '', costUsd: null }))
      if (pick() < 0.7) t.add(timed({ kind: 'state', state: 'idle' }))
      turnOpen = false
    } else t.add(timed({ kind: 'queue', messages: [] }))
    const build = assertSame(t, turnOpen, `seed ${seed}, step ${s}`)
    if (helperOnly) {
      counts.helper++
      if (build.rebuiltFrom === build.events.length) counts.kept++
    }
  }
  return counts
}

test('helpers started at random build the rows of building every event, mostly replacing only their own row', () => {
  let helper = 0
  let kept = 0
  for (const seed of [21, 22, 23, 24, 25, 26]) {
    const counts = helperReplay(seed, 400)
    helper += counts.helper
    kept += counts.kept
  }
  assert.ok(kept > helper * 0.9, `${kept} of ${helper} helper updates replaced only helper rows`)
})

test('files that went to a chat app follow the reply that sent them, which links the ones that are no picture', () => {
  const file = { id: 'f1', name: 'report.pdf', size: 3, mimeType: 'application/pdf', path: '/x' }
  const items = transcript([
    { kind: 'text', text: 'Here.\n\n![Report](/tmp/report.pdf)' },
    { kind: 'result', text: '', isError: false },
    { kind: 'files-sent', app: 'whatsapp', files: [file], from: ['/tmp/report.pdf'] },
  ])
  assert.match(items.find((item) => item.kind === 'text').text, /^Here\.\n\n\[Report\]\(<\/tmp\/report\.pdf>\)$/)
  const sent = items.find((item) => item.kind === 'files-sent')
  assert.equal(sent.app, 'whatsapp')
  assert.deepEqual(sent.files, [file])
})
