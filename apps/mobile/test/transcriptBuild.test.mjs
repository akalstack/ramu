import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule, sharedModule } from './tsModule.mjs'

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

test('appending to a long thread costs its new turns, not its length', () => {
  const time = (turns) => {
    let now = 0
    const at = () => (now += 1_000)
    const t = thread()
    for (let n = 0; n < turns; n++) plainTurn(t, at, n)
    t.build()
    t.add({ kind: 'user', text: 'next', at: at() })
    t.build(true)
    // Warm up, then time appends of a few events each, as live updates arrive.
    let k = 0
    const append = () => {
      const id = `live-${k++}`
      t.add({
        kind: 'tool-use',
        toolUseId: id,
        name: 'Bash',
        title: 'ls',
        summary: 'ls',
        toolKind: 'execute',
        at: at(),
      })
      t.add({ kind: 'tool-result', toolUseId: id, summary: 'ok', isError: false, at: at() })
      t.build(true)
    }
    for (let n = 0; n < 5; n++) append()
    const started = performance.now()
    for (let n = 0; n < 20; n++) append()
    const appendMs = (performance.now() - started) / 20
    const fullStarted = performance.now()
    for (let n = 0; n < 5; n++) t.full(true)
    return { events: t.rows.size, appendMs, fullMs: (performance.now() - fullStarted) / 5 }
  }
  const small = time(60)
  const large = time(300)
  // 5,000 events: an append rebuilds the turn at work, a small part of the full build, and about what it costs on a
  // thread a fifth the size.
  assert.ok(large.events >= 5_000, `${large.events} events`)
  assert.ok(
    large.appendMs < large.fullMs / 4,
    `append ${large.appendMs.toFixed(3)}ms, full ${large.fullMs.toFixed(3)}ms`,
  )
  assert.ok(
    large.appendMs < small.appendMs * 3 + 0.5,
    `append at ${large.events} events ${large.appendMs.toFixed(3)}ms, at ${small.events} ${small.appendMs.toFixed(3)}ms`,
  )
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
