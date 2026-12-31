import { expect, it } from 'vitest'
import {
  blockerTally,
  blockerTallyLine,
  briefRowHost,
  briefRowLook,
  briefRowSubject,
  briefRows,
  buildNeedsYou,
  finishedSince,
  needsYouBlocker,
  type NeedsYouChat,
  isHostRow,
} from '../src/needsYou'
import { pairAskText, signInText } from '../src/hostAsks'
import { kindDestination, mergedDestination, NOTICE_KINDS, type NoticeKind } from '../src/chat/noticeRouting'
import { needsYouInput, isHostDestination, type HostOverview } from '../src/hostOverview'

const now = Date.now()
const chat = (computerId: string, taskId = 'same'): NeedsYouChat => ({
  id: JSON.stringify([computerId, taskId]),
  taskId,
  computerId,
  status: 'needs-input',
  lastActiveAt: now,
  sessionId: 'session',
})

const openPr = (stage: 'ready' | 'conflicts') => ({
  repoId: 'r',
  number: 1,
  title: 'Fix',
  url: 'u',
  state: 'open' as const,
  draft: false,
  stage,
})
const approvalAsked = { count: 1, approvals: 1, connectors: 0, requests: [] }
const low = { availableBytes: 1, idleThreads: [], idleBytes: 0 }

it('keeps unfinished goals out of Completed between turns and lists only a turn limit in Needs you', () => {
  const states = ['active', 'paused', 'blocked', 'turn-limit', 'completed'] as const
  const chats: NeedsYouChat[] = states.map((status) => ({
    ...chat('host', status),
    status: 'ready-for-review' as const,
    goalState: { status },
  }))
  chats.push({
    ...chat('host', 'limit'),
    status: 'ready-for-review',
    goalState: { status: 'paused', pausedBy: 'provider-limit' },
  })
  const result = buildNeedsYou({ chats, now })
  expect(result.running.map((item) => item.taskId)).toEqual(['active', 'limit'])
  // A paused or blocked goal asks nothing, so it is neither waiting on the person nor completed.
  expect(result.waiting.map((item) => item.taskId)).toEqual(['turn-limit'])
  expect(result.completed.map((item) => item.taskId)).toEqual(['completed'])
})

it('keeps a thread with independent helpers still running out of Completed, like the finished-thread gate', () => {
  const idle = { ...chat('host', 'helpers'), status: 'ready-for-review' as const }
  const result = buildNeedsYou({
    chats: [
      { ...idle, helperSummary: { active: 2 } },
      { ...idle, taskId: 'settled', id: 'settled', helperSummary: { active: 0 } },
      { ...idle, taskId: 'asks', id: 'asks', status: 'needs-input' as const, helperSummary: { active: 1 } },
    ],

    now,
  })
  expect(result.running.map((item) => item.taskId)).toEqual(['helpers'])
  expect(result.completed.map((item) => item.taskId)).toEqual(['settled'])
  // A request waiting on the person still comes first, whatever the helpers are doing.
  expect(result.waiting.map((item) => item.taskId)).toEqual(['asks'])
})

it('prefers a refreshed mobile goal over a stale task summary, including an explicitly cleared goal', () => {
  const base = { ...chat('host'), status: 'idle' as const, goalState: { status: 'active' as const } }
  const result = buildNeedsYou({
    chats: [
      { ...base, id: 'cleared', goal: null },
      { ...base, id: 'completed', goal: { status: 'completed' } },
    ],

    now,
  })
  expect(result.running).toEqual([])
  expect(result.completed.map((item) => item.id)).toEqual(['cleared', 'completed'])
})

it('filters every Needs you section and badge by the owning host even when resource IDs collide', () => {
  const chats = [
    chat('a'),
    chat('b'),
    { ...chat('a', 'failed'), status: 'failed' as const },
    { ...chat('b', 'failed'), status: 'failed' as const },
  ]
  const all = buildNeedsYou({ chats, now })
  expect(all.needsYou).toBe(4)
  const filtered = buildNeedsYou({ chats, computerId: 'b', now })
  expect(filtered.needsYou).toBe(2)
  expect(filtered.waiting.map((c) => c.computerId)).toEqual(['b'])
  expect(filtered.failed.map((c) => c.computerId)).toEqual(['b'])
  expect(chats).toHaveLength(4)
})

it('counts only reachable hosts, keeping an offline host’s last known rows apart as stale', () => {
  const chats = [
    chat('a'),
    { ...chat('b'), status: 'failed' as const },
    { ...chat('b', 'pr'), status: 'idle' as const, pullRequest: openPr('ready') },
    { ...chat('b', 'running'), status: 'running' as const },
  ]
  const lowMemory = [{ computerId: 'b', low }]
  const model = buildNeedsYou({ chats, lowMemory, online: (id) => id === 'a', now })
  expect(model.needsYou).toBe(1)
  expect(briefRows(model).map((row) => (isHostRow(row) ? 'memory' : row.chat.taskId))).toEqual(['same'])
  expect(model.lowMemory).toEqual([])
  expect(briefRows(model.offline).map((row) => (isHostRow(row) ? '' : row.chat.taskId))).toEqual(['same', 'pr'])
  // Running threads still list from what was last seen; only what asks for the person must be live.
  expect(model.running.map((item) => item.taskId)).toEqual(['running'])
  expect(model.empty).toBe(false)
})

it('counts exactly the rows the Brief shows, each thread once, and drops another host’s rows once it clears them', () => {
  const asking = { ...chat('b', 'both'), inputSummary: approvalAsked, pullRequest: openPr('ready') }
  const chats: NeedsYouChat[] = [
    chat('a'),
    asking,
    { ...chat('b', 'failed'), status: 'failed' },
    { ...chat('b', 'review'), status: 'idle', pullRequest: openPr('ready') },
  ]
  const lowMemory = [{ computerId: 'a', low }]
  const before = buildNeedsYou({ chats, lowMemory, now })
  expect(before.needsYou).toBe(briefRows(before).length)
  expect(before.needsYou).toBe(5)
  // Host b answered, archived one and marked one done, as its next overview says.
  const after = buildNeedsYou({
    chats: [
      chat('a'),
      { ...asking, status: 'idle', inputSummary: null },
      { ...chat('b', 'failed'), status: 'archived' },
      { ...chat('b', 'review'), status: 'idle', pullRequest: openPr('ready'), doneAt: now },
    ],
    lowMemory,
    now,
  })
  expect(briefRows(after).map((row) => (isHostRow(row) ? 'memory' : row.chat.taskId))).toEqual([
    'same',
    'both',
    'memory',
  ])
  expect(after.needsYou).toBe(briefRows(after).length)
})

it('applies host filtering before completed limits and day grouping', () => {
  const chats = Array.from({ length: 60 }, (_, i) => ({ ...chat('a', `${i}`), status: 'idle' as const }))
  chats.push({ ...chat('b'), status: 'idle', lastActiveAt: now - 1000 })
  const result = buildNeedsYou({ chats, computerId: 'b', now })
  expect(result.completed.map((c) => c.computerId)).toEqual(['b'])
  expect(result.days.flatMap((day) => day.items)).toHaveLength(1)
})

it('uses active agent state and routes native helpers to their parent session on their own host', () => {
  const data = {
    projects: [],

    errors: [],
    tasks: [{ id: 'same', projectId: 'p', title: 'Task', status: 'idle', lastActiveAt: now }],
    agents: [
      { id: 'old', taskId: 'same', createdAt: 1, state: 'idle' },
      {
        id: 'helper',
        taskId: 'same',
        createdAt: 2,
        state: 'needs-input',
        nativeTask: { agentId: 'h' },
        parentId: 'parent',
      },
    ],
  } as unknown as HostOverview
  const input = needsYouInput([
    { id: 'a', data },
    { id: 'b', data },
  ])
  expect(new Set(input.chats.map((c) => c.id)).size).toBe(2)
  expect(input.chats[1]).toMatchObject({ computerId: 'b', taskId: 'same', status: 'needs-input', sessionId: 'parent' })
  expect(buildNeedsYou(input).waiting).toHaveLength(2)
})

it('validates navigation destinations before IPC dispatch', () => {
  for (const destination of [
    { kind: 'needs-you' },
    { kind: 'new' },
    { kind: 'new', projectId: 'p' },
    { kind: 'task', taskId: 't' },
    { kind: 'task', taskId: 't', sessionId: 'helper', requestId: 'r' },
    { kind: 'task', taskId: 't', section: 'needs-you' },
    { kind: 'alert', taskId: 't', sessionId: 's' },
    { kind: 'alert', taskId: 't', sessionId: 'helper', requestId: 'r' },
    { kind: 'project', projectId: 'p' },
  ])
    expect(isHostDestination(destination)).toBe(true)
  for (const destination of [
    null,
    'task',
    { kind: 'task' },
    { kind: 'task', taskId: '' },
    { kind: 'task', taskId: 't', sessionId: 3 },
    // A request is always addressed within its session.
    { kind: 'task', taskId: 't', requestId: 'r' },
    { kind: 'task', taskId: 't', section: 'settings' },
    { kind: 'alert', taskId: '' },
    { kind: 'alert', taskId: 't', requestId: 'r' },
    { kind: 'shell', command: 'x' },
    // Adding a project on another host now runs in the window that asks (its own folder browser).
    { kind: 'add-project' },
  ])
    expect(isHostDestination(destination)).toBe(false)
})

it('preserves done markers when adapting desktop tasks into the shared Needs you model', () => {
  const data = {
    projects: [],
    agents: [],

    errors: [],
    tasks: [{ id: 'done', status: 'needs-input', lastActiveAt: now, doneAt: now }],
  } as unknown as HostOverview
  const input = needsYouInput([{ id: 'a', data }])
  expect(input.chats[0]?.doneAt).toBe(now)
  expect(buildNeedsYou(input).waiting).toEqual([])
})

it('only accepts supported host thread commands with the required arguments', async () => {
  const { isHostTaskCommand } = await import('../src/hostOverview')
  expect(isHostTaskCommand('tasks.pin', ['same-id', true])).toBe(true)
  expect(isHostTaskCommand('tasks.rename', ['same-id', 'Renamed'])).toBe(true)
  expect(isHostTaskCommand('tasks.delete', ['same-id', false])).toBe(true)
  expect(isHostTaskCommand('tasks.pin', ['same-id', 'true'])).toBe(false)
  expect(isHostTaskCommand('tasks.rename', ['same-id', ' '])).toBe(false)
  expect(isHostTaskCommand('tasks.delete', ['', true])).toBe(false)
  expect(isHostTaskCommand('background.stop', [])).toBe(false)
})

it('puts async questions and approvals in Waiting even when execution continues, and keeps them out of Completed', () => {
  const summary = { count: 1, approvals: 1, connectors: 0, requests: [] }
  const chats: NeedsYouChat[] = [
    {
      id: 'live',
      computerId: 'a',
      taskId: 'live',
      sessionId: 's',
      status: 'running',
      lastActiveAt: now,
      inputSummary: summary,
    },
    {
      id: 'idle',
      computerId: 'a',
      taskId: 'idle',
      sessionId: 'i',
      status: 'idle',
      lastActiveAt: now,
      inputSummary: { ...summary, approvals: 0 },
    },
  ]
  const result = buildNeedsYou({ chats })
  expect(result.waiting.map((chat) => chat.id)).toEqual(['live', 'idle'])
  expect(result.running).toEqual([])
  expect(result.days.flatMap((day) => day.items)).toEqual([])
  const cleared = buildNeedsYou({
    chats: chats.map((chat) => ({ ...chat, inputSummary: null })),
  })
  expect(cleared.waiting).toEqual([])
  expect(cleared.running.map((chat) => chat.id)).toEqual(['live'])
})

it('treats a host that sends no goal summary as unknown rather than inventing a goal or hiding the thread', () => {
  const data = {
    projects: [],

    errors: [],
    tasks: [{ id: 't', projectId: 'p', title: 'Old host task', status: 'ready-for-review', lastActiveAt: now }],
    agents: [{ id: 's', taskId: 't', createdAt: 1, state: 'idle' }],
  } as unknown as HostOverview
  const input = needsYouInput([{ id: 'old', data }])
  expect(input.chats[0]?.goalState).toBeUndefined()
  const result = buildNeedsYou({ ...input, now })
  expect(result.running).toEqual([])
  expect(result.completed.map((item) => item.taskId)).toEqual(['t'])
})

it('says what a waiting thread needs: requests first (approval, connector, question), then the goal', () => {
  const base = { ...chat('host'), status: 'ready-for-review' as const }
  const summary = (approvals: number, connectors: number, count: number) => ({
    count,
    approvals,
    connectors,
    requests: [],
  })
  expect(needsYouBlocker({ ...base, inputSummary: summary(2, 1, 4) })).toEqual({ kind: 'approval', count: 2 })
  expect(needsYouBlocker({ ...base, inputSummary: summary(0, 1, 3) })).toEqual({ kind: 'connector', count: 1 })
  expect(needsYouBlocker({ ...base, inputSummary: summary(0, 0, 3) })).toEqual({ kind: 'question', count: 3 })
  // A blocked goal that asked no question has nothing for the person to answer.
  expect(needsYouBlocker({ ...base, goalState: { status: 'blocked', reason: 'Needs a test database' } })).toBeNull()
  expect(needsYouBlocker({ ...base, goalState: { status: 'turn-limit' } })).toEqual({ kind: 'turn-limit' })
  // A goal the person paused waits on their own choice, not on them.
  expect(needsYouBlocker({ ...base, goalState: { status: 'paused', pausedBy: 'user' } })).toBeNull()
})

it('gives no blocker for a thread that is not waiting, and a generic question when only the status says so', () => {
  const base = { ...chat('host'), status: 'ready-for-review' as const }
  expect(needsYouBlocker(base)).toBeNull()
  expect(needsYouBlocker({ ...base, goalState: { status: 'active' } })).toBeNull()
  expect(needsYouBlocker({ ...base, goalState: { status: 'paused', pausedBy: 'provider-limit' } })).toBeNull()
  expect(needsYouBlocker({ ...base, status: 'needs-input' })).toEqual({ kind: 'question', count: 1 })
})

it('tallies waiting threads by what they need, in the order a person acts on them', () => {
  const waiting = (taskId: string, extra: Partial<NeedsYouChat>): NeedsYouChat => ({
    ...chat('host', taskId),
    ...extra,
  })
  const input = (approvals: number, connectors: number, count: number) => ({
    count,
    approvals,
    connectors,
    questions: count - approvals - connectors,
    other: 0,
    requests: [],
  })
  const tally = blockerTally([
    waiting('a', { inputSummary: input(0, 1, 1) }),
    waiting('b', { inputSummary: input(2, 0, 2) }),
    waiting('c', { inputSummary: input(1, 1, 2) }),
    waiting('d', { status: 'ready-for-review' }),
    waiting('e', { goalState: { status: 'turn-limit' } }),
  ])
  expect(tally).toEqual([
    { kind: 'approval', threads: 2 },
    { kind: 'connector', threads: 1 },
    { kind: 'turn-limit', threads: 1 },
  ])
  expect(blockerTally([])).toEqual([])
})

it('writes the tally as one translated line', () => {
  const line = blockerTallyLine(
    [
      { kind: 'approval', threads: 2 },
      { kind: 'connector', threads: 1 },
    ],
    (source, values) => source.replace('{0}', String(values['0'])),
  )
  expect(line).toBe('2 need approval · 1 need sign-in')
})

it('groups sign-ins by connector so threads waiting on the same one read as a single ask', () => {
  const request = (connector?: string) => ({
    sessionId: 's',
    requestId: 'r',
    kind: 'connector' as const,
    title: 'Sign in',
    ...(connector ? { connector } : {}),
  })
  const signIn = (taskId: string, connector?: string): NeedsYouChat => ({
    ...chat('host', taskId),
    inputSummary: { count: 1, approvals: 0, connectors: 1, requests: [request(connector)] },
  })
  const tally = blockerTally([signIn('a', 'Atlassian'), signIn('b', 'Atlassian'), signIn('c', 'Linear'), signIn('d')])
  expect(tally).toEqual([
    { kind: 'connector', threads: 2, connector: 'Atlassian' },
    { kind: 'connector', threads: 1, connector: 'Linear' },
    { kind: 'connector', threads: 1 },
  ])
  expect(blockerTallyLine(tally, (source, values) => source.replace(/\{(\d)\}/g, (_m, i) => String(values[i])))).toBe(
    '2 need sign-in to Atlassian · 1 need sign-in to Linear · 1 need sign-in',
  )
  expect(needsYouBlocker(signIn('a', 'Atlassian'))).toEqual({ kind: 'connector', count: 1, connector: 'Atlassian' })
})

it('orders the Brief: requests, failures, then limits, and counts failures until seen', () => {
  const blocked = { ...chat('a', 'goal'), status: 'idle' as const, goalState: { status: 'turn-limit' as const } }
  const failed = { ...chat('b', 'failed'), status: 'failed' as const }
  const approval = {
    ...chat('a', 'approval'),
    inputSummary: { count: 1, approvals: 1, connectors: 0, requests: [] },
  }
  const input = { chats: [blocked, failed, approval], now }
  const model = buildNeedsYou(input)
  expect(
    briefRows(model).map(
      (row) => row.kind + (row.kind === 'blocker' ? `:${row.chat.taskId}` : '') + (row.more ? `+${row.more}` : ''),
    ),
  ).toEqual(['blocker:approval', 'failure', 'blocker:goal'])
  expect(model.needsYou).toBe(3)
  const seen = buildNeedsYou({ ...input, failureSeen: (entry) => entry.taskId === 'failed' })
  expect(seen.needsYou).toBe(2)
  expect(seen.failed).toEqual([])
  // Seen failures still belong in finished work; only the ask goes away.
  expect(seen.completed.map((entry) => entry.taskId)).toContain('failed')
})

it('counts finished threads since the last visit', () => {
  const finished = { ...chat('a', 'done'), status: 'ready-for-review' as const, lastActiveAt: now - 10 }
  const model = buildNeedsYou({ chats: [finished], now })
  expect(finishedSince(model, now - 20)).toBe(1)
  expect(finishedSince(model, now)).toBe(0)
})

it('asks for pull requests whose next step is the person’s, after requests and beside failures', () => {
  const pr = (taskId: string, stage: 'replies-ready' | 'ready' | 'checks-pending'): NeedsYouChat => ({
    ...chat('host', taskId),
    status: 'idle',
    pullRequest: { repoId: 'r', number: 3, title: 'Fix', url: `u/${taskId}`, state: 'open', draft: false, stage },
  })
  const approval = {
    ...chat('host', 'approval'),
    inputSummary: { count: 1, approvals: 1, connectors: 0, requests: [] },
  }
  const model = buildNeedsYou({
    chats: [pr('replies', 'replies-ready'), pr('merge', 'ready'), pr('waiting', 'checks-pending'), approval],

    now,
  })
  expect(model.pullRequests.map((entry) => entry.taskId).sort()).toEqual(['merge', 'replies'])
  expect(briefRows(model).map((row) => row.kind)).toEqual(['blocker', 'pull-request', 'pull-request'])
  expect(model.needsYou).toBe(3)
})

it('asks for a pull request that waits on review with nobody asked, and not for one with reviewers', () => {
  const waiting = { approvals: 1, codeOwner: false, conversations: 0, changesBy: [], queue: false }
  const pr = (taskId: string, from: string[]): NeedsYouChat => ({
    ...chat('host', taskId),
    status: 'idle',
    pullRequest: {
      repoId: 'r',
      number: 3,
      title: 'Fix',
      url: `u/${taskId}`,
      state: 'open',
      draft: false,
      stage: 'review-required',
      waiting: { ...waiting, from },
    },
  })
  const model = buildNeedsYou({ chats: [pr('nobody', []), pr('asked', ['ana'])], now })
  expect(model.pullRequests.map((entry) => entry.taskId)).toEqual(['nobody'])
})

it('marks each Brief row by how serious it is, the same on every device', () => {
  const pr = (stage: 'conflicts' | 'ready'): NeedsYouChat => ({
    ...chat('host', stage),
    pullRequest: { repoId: 'r', number: 1, title: 'Fix', url: 'u', state: 'open', draft: false, stage },
  })
  const look = (row: Parameters<typeof briefRowLook>[0]) => briefRowLook(row)
  expect(look({ kind: 'pull-request', chat: pr('conflicts') })).toEqual({ mark: 'conflicts', tone: 'bad' })
  expect(look({ kind: 'pull-request', chat: pr('ready') })).toEqual({ mark: 'pull-request', tone: 'warn' })
  expect(look({ kind: 'failure', chat: chat('host') })).toEqual({ mark: 'failed', tone: 'bad' })
  expect(look({ kind: 'blocker', chat: chat('host'), blocker: { kind: 'approval', count: 1 } })).toEqual({
    mark: 'approval',
    tone: 'warn',
  })
  expect(look({ kind: 'blocker', chat: chat('host'), blocker: { kind: 'turn-limit' } }).tone).toBe('warn')
})

it('lists learning reviews waiting for Apply on the online hosts in scope', () => {
  const proposal = JSON.stringify({ memories: [{ title: 'Note' }], skills: [], archive: [] })
  const job = (id: string, status: 'pending' | 'applied', createdAt: number) => ({
    id,
    sessionId: 's',
    projectId: null,
    seq: 3,
    status,
    createdAt,
    error: null,
    proposal,
  })
  const reviews = [
    { computerId: 'a', job: job('old', 'pending', 1) },
    { computerId: 'a', job: job('new', 'pending', 2) },
    { computerId: 'a', job: job('saved', 'applied', 3) },
    { computerId: 'b', job: job('elsewhere', 'pending', 4) },
  ]
  const all = buildNeedsYou({ chats: [], reviews, now })
  expect(all.learningReviews.map((review) => review.job.id)).toEqual(['elsewhere', 'new', 'old'])
  expect(all.empty).toBe(false)
  const scoped = buildNeedsYou({ chats: [], reviews, computerId: 'a', now })
  expect(scoped.learningReviews.map((review) => review.job.id)).toEqual(['new', 'old'])
  const offline = buildNeedsYou({ chats: [], reviews, online: (id) => id === 'a', now })
  expect(offline.learningReviews.map((review) => review.job.id)).toEqual(['new', 'old'])
})

it('says which thread keeps an overloaded host busy, and omits unreachable hosts', () => {
  const thread = {
    taskId: 't9',
    cpu: 640,
    items: [{ kind: 'command' as const, id: 'c', name: 'vite', pid: 1, rssBytes: 1, cpu: 640 }],
  }
  const overload = { kind: 'thread' as const, ramu: 90, apps: [], thread }
  const overloaded = [{ computerId: 'a', overload, title: 'Build the site' }]
  const model = buildNeedsYou({ chats: [], overloaded, now: 0 })
  expect(model.needsYou).toBe(1)
  const [row] = briefRows(model)
  expect(row).toMatchObject({ kind: 'overloaded', busy: { title: 'Build the site' } })
  expect(isHostRow(row!)).toBe(true)
  expect(briefRowLook(row!)).toEqual({ mark: 'processor', tone: 'warn' })
  expect(briefRowHost(row!)).toBe('a')
  // An unreachable host's reading is not current.
  expect(buildNeedsYou({ chats: [], overloaded, online: () => false, now: 0 }).overloaded).toEqual([])
})

it('lists in Needs you whatever a notification sends there, with a badge equal to its rows', () => {
  // The thread state each notice kind comes from; a kind with no entry has no thread to list.
  const states: Partial<Record<NoticeKind, NeedsYouChat>> = {
    input: { ...chat('host', 'asks'), status: 'needs-input', inputSummary: approvalAsked },
    failed: { ...chat('host', 'broke'), status: 'failed' },
  }
  const toNeedsYou = NOTICE_KINDS.filter((kind) => kindDestination(kind) === 'needs-you')
  expect(toNeedsYou.length).toBeGreaterThan(0)
  for (const kind of toNeedsYou) {
    const thread = states[kind]
    expect(thread, `${kind} needs a thread state that Needs you lists`).toBeDefined()
    const model = buildNeedsYou({ chats: [thread!], now })
    expect(briefRows(model), kind).toHaveLength(1)
    expect(model.needsYou, kind).toBe(briefRows(model).length)
  }
  // Pushes sent together open Needs you only when it holds one of them.
  expect(mergedDestination(['done', 'input'])).toBe('needs-you')
  expect(mergedDestination(['done', 'done'])).not.toBe('needs-you')
  // Finished, reviewed and plan notices are never in Needs you, so none sends there.
  expect(NOTICE_KINDS.filter((kind) => kindDestination(kind) === 'needs-you')).toEqual(['input', 'failed'])
})

it('lists a signed-out app or login and a waiting device once each, and folds the threads a login stopped into its row', () => {
  const failedChat = (taskId: string): NeedsYouChat => ({ ...chat('mini', taskId), status: 'failed' })
  const host = {
    projects: [],
    tasks: [],
    agents: [],
    errors: [],
    resources: {
      memory: null,
      low: null,
      signIns: [
        { kind: 'chat-app', id: 'c1', app: 'whatsapp' },
        { kind: 'chat-app', id: 'c2', app: 'slack' },
        { kind: 'provider', provider: 'claude-code', accountId: 'work', threads: ['a', 'b'] },
      ],
      pairAsks: [{ id: 'r1', name: 'Demo phone' }],
    },
  } as unknown as HostOverview
  const input = {
    ...needsYouInput([{ id: 'mini', data: host }]),
    chats: [failedChat('a'), failedChat('b'), failedChat('c')],
  }
  const model = buildNeedsYou({ ...input, online: () => true })
  expect(model.failed.map(({ taskId }) => taskId)).toEqual(['c'])
  expect(model.needsYou).toBe(5)
  const rows = briefRows(model)
  expect(rows.map((row) => [row.kind, briefRowSubject(row)])).toEqual([
    ['pair-ask', 'r1'],
    ['sign-in', 'chat-app:c1'],
    ['sign-in', 'chat-app:c2'],
    ['sign-in', 'provider:claude-code:work'],
    ['failure', 'c'],
  ])
  expect(rows.slice(0, 4).every(isHostRow)).toBe(true)
  const say = (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]))
  expect(signInText(host.resources!.signIns![0]!, 'Mac mini', say)).toEqual({
    title: 'WhatsApp is signed out on Mac mini',
    detail: 'Messages are not answered',
  })
  expect(signInText(host.resources!.signIns![2]!, 'Mac mini', say).detail).toBe('2 threads stopped')
  expect(pairAskText(host.resources!.pairAsks![0]!, 'Mac mini', say).title).toBe(
    'Demo phone wants to connect to Mac mini',
  )
  // A host this device cannot reach asks for nothing.
  expect(buildNeedsYou({ ...input, online: () => false }).needsYou).toBe(0)
})
