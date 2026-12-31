import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Shared modules import their siblings without an extension, as the app's bundler resolves them; Node needs `.ts`.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && context.parentURL?.includes('/packages/shared/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { approvalSheetText, needsYouItemCount, needsYouModel, triageGroups, triageItems } =
  await import('../src/runtime/needsYouItems.ts')
const { approvalView } = await import('@ramu/shared/approvalCard')
const { buildNeedsYou } = await import('../src/runtime/needsYou.ts')

const NOW = new Date(2026, 9, 17, 15, 0, 0).getTime()
let n = 0
const chat = (over = {}) => ({
  id: `c${++n}`,
  taskId: `t${n}`,
  computerId: 'mac',
  status: 'idle',
  lastActiveAt: NOW - 1000,
  sessionId: `s${n}`,
  ...over,
})
const notice = (kind, over = {}) => ({ id: `n${++n}`, kind, title: kind, body: '', at: NOW, ...over })
const held = (host, over = {}) => ({
  host,
  held: { taskId: `h${++n}`, title: 'Held', projectId: 'p', reason: 'uncommitted', due: 'archive', at: NOW, ...over },
})
const stranded = () => ({
  copy: { taskId: `s${++n}`, hostId: 'away', hostName: 'Away', title: 'Stuck', running: true, recordedAt: NOW },
  hosts: ['mac'],
})
const pendingReview = (computerId, over = {}) => ({
  computerId,
  job: {
    id: `j${++n}`,
    sessionId: `s${n}`,
    projectId: null,
    seq: 1,
    status: 'pending',
    createdAt: NOW,
    error: null,
    proposal: JSON.stringify({ memories: [{ title: 'Note' }], skills: [], archive: [] }),
    ...over,
  },
})

test('Needs you counts thread rows, held and stranded threads, waiting learning reviews and reminders once each, ignoring informational notices', () => {
  const model = buildNeedsYou({
    now: NOW,
    chats: [chat({ status: 'needs-input' }), chat({ status: 'failed' }), chat({ status: 'running' })],
    reviews: [pendingReview('mac')],
  })
  const notices = {
    mac: [notice('reminder'), notice('brief'), notice('pull-request')],
    mini: [notice('reminder'), notice('artifact', { artifactId: 'p1' })],
  }
  // One waiting, one failed, two held, one learning review, one stranded and two reminders;
  // pinned-page artifact notices, brief and pull-request notices are not counted.
  const input = { model, notices, host: null, held: [held('mac'), held('mini')], stranded: [stranded()] }
  assert.equal(needsYouItemCount(input), 8)
})

test('A host picked on the screen counts only its own notices, held threads and learning reviews', () => {
  const model = buildNeedsYou({ now: NOW, chats: [], reviews: [pendingReview('mac')], computerId: 'mini' })
  const notices = { mac: [notice('reminder')], mini: [notice('reminder')] }
  const input = { model, notices, host: 'mini', held: [held('mac')], stranded: [] }
  assert.equal(needsYouItemCount(input), 1)
  assert.equal(needsYouItemCount({ ...input, notices: {}, host: null, held: [] }), 0)
})

test('Needs you groups items as Decide, Failed and Ready for review, in that order', () => {
  const model = buildNeedsYou({
    now: NOW,
    chats: [
      chat({ status: 'failed' }),
      chat({ status: 'needs-input', inputSummary: { count: 1, approvals: 1, connectors: 0, requests: [] } }),
      chat({
        status: 'idle',
        pullRequest: {
          repoId: 'r',
          number: 1,
          title: 'Fix',
          url: 'https://x/pull/1',
          state: 'open',
          draft: false,
          stage: 'ready',
        },
      }),
    ],
    reviews: [pendingReview('mac')],
  })
  const notices = { mac: [notice('reminder'), notice('artifact', { artifactId: 'p' })] }
  const items = triageItems({ model, notices, host: null, held: [held('mac')], stranded: [stranded()] })
  const groups = triageGroups(items)
  assert.deepEqual(
    groups.map(({ group, items: rows }) => [group, rows.map((item) => item.place)]),
    [
      ['decide', ['approvals', 'held', 'learning', 'reminders']],
      ['failed', ['stranded', 'failed']],
      ['review', ['reviews']],
    ],
  )
})

test('Needs you lists every row the badge counts: a low disk and a thread waiting on an approval, on every host or one', () => {
  const approval = {
    count: 1,
    approvals: 1,
    connectors: 0,
    requests: [{ requestId: 'r1', kind: 'approval', title: 'Allow Bash?' }],
  }
  const chats = [
    // The host keeps a thread with an open approval running; the approval alone makes it wait on the person.
    chat({ status: 'running', inputSummary: approval }),
    chat({ status: 'running', computerId: 'mini' }),
  ]
  const lowDisk = { freeBytes: 14e9, totalBytes: 245e9, safeBytes: 0, critical: false }
  const work = (id) => ({
    learning: null,
    resources: id === 'mac' ? { low: null, lowDisk } : null,
  })
  const computers = [{ id: 'mac' }, { id: 'mini' }]
  const of = (host) =>
    needsYouModel({ host, chats, computers, online: () => true, work, failureSeen: () => false, now: NOW })
  const input = (host) => ({ model: of(host), notices: {}, host, held: [], stranded: [] })
  // The badge: every host.
  const badge = needsYouItemCount(input(null))
  assert.equal(badge, 2)
  // The screen with All hosts lists the same two, the approval first.
  const listed = triageItems(input(null))
  assert.deepEqual(
    listed.map((item) => (item.kind === 'row' ? item.row.kind : item.kind)),
    ['blocker', 'low-disk'],
  )
  assert.equal(listed.length, badge)
  // One host picked keeps both of its own and nothing of the other host.
  assert.equal(triageItems(input('mac')).length, 2)
  assert.equal(triageItems(input('mini')).length, 0)
})

test('An approval sheet shows the exact command in full, the host and folder it runs in, and why', () => {
  const command = `pnpm --filter server db:migrate\n${'echo step\n'.repeat(200)}`.trim()
  const event = {
    kind: 'permission-request',
    requestId: 'r1',
    toolName: 'Bash',
    title: 'Bash',
    detail: `${command}\nApplies the new columns before the tests run.`,
    approvalCommand: command,
  }
  const shown = approvalSheetText(
    { view: approvalView(event), command: event.detail, cwd: '/Users/me/shop' },
    'MacBook',
  )
  assert.equal(shown.input?.code, true)
  assert.equal(shown.input?.text, command)
  assert.equal(shown.where, 'MacBook · /Users/me/shop')
  assert.equal(shown.why, 'Applies the new columns before the tests run.')
  // An older host does not send the folder; the sheet still says which host.
  assert.equal(approvalSheetText({ view: approvalView(event), command: event.detail }, 'MacBook').where, 'MacBook')
})

test('a host the Ramu account signed out waits on the person, once per host', () => {
  const model = needsYouModel({
    host: null,
    chats: [],
    computers: [{ id: 'mac' }, { id: 'away' }],
    online: (id) => id === 'mac',
    work: () => ({ learning: null, resources: { memory: null, low: null, accountEndedAt: NOW } }),
    failureSeen: () => false,
    now: NOW,
  })
  assert.equal(model.needsYou, 1)
  const items = triageItems({ model, notices: {}, host: null, held: [], stranded: [] })
  assert.deepEqual(
    items.map((item) => [item.host, item.place, item.row.kind]),
    [['mac', 'other', 'account-ended']],
  )
})

test('signed-out apps and waiting devices are rows of their own on the phone, counted as on the desktop', () => {
  const model = needsYouModel({
    host: null,
    chats: [],
    computers: [{ id: 'mac' }],
    online: () => true,
    work: () => ({
      learning: null,
      resources: {
        memory: null,
        low: null,
        signIns: [
          { kind: 'chat-app', id: 'c1', app: 'whatsapp' },
          { kind: 'chat-app', id: 'c2', app: 'slack' },
        ],
        pairAsks: [{ id: 'r1', name: 'Demo phone' }],
      },
    }),
    failureSeen: () => false,
    now: NOW,
  })
  assert.equal(model.needsYou, 3)
  const items = triageItems({ model, notices: {}, host: null, held: [], stranded: [] })
  assert.equal(new Set(items.map((item) => item.id)).size, 3)
  assert.deepEqual(
    items.map((item) => [item.place, item.row.kind]),
    [
      ['other', 'pair-ask'],
      ['other', 'sign-in'],
      ['other', 'sign-in'],
    ],
  )
})
