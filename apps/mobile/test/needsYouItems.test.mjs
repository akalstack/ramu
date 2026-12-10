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
const quietItem = (over = {}) => ({ id: `q${++n}`, kind: 'mail', title: 'Reply', since: NOW - 4 * 86_400_000, ...over })
const held = (host, over = {}) => ({
  host,
  held: { taskId: `h${++n}`, title: 'Held', projectId: 'p', reason: 'uncommitted', due: 'archive', at: NOW, ...over },
})
const stranded = () => ({
  copy: { taskId: `s${++n}`, hostId: 'away', hostName: 'Away', title: 'Stuck', running: true, recordedAt: NOW },
  hosts: ['mac'],
})

test('Needs you counts thread rows, held and stranded threads, live apps down, pinned pages, reminders and gone quiet items once each', () => {
  const model = buildNeedsYou({
    now: NOW,
    chats: [chat({ status: 'needs-input' }), chat({ status: 'failed' }), chat({ status: 'running' })],
    quiet: [{ computerId: 'mac', item: quietItem() }],
  })
  const notices = {
    mac: [notice('incident'), notice('reminder'), notice('brief'), notice('pull-request')],
    mini: [notice('reminder'), notice('artifact', { artifactId: 'p1' })],
  }
  // One waiting, one failed, two held, one stranded, one incident, one pinned page, two reminders and one gone quiet
  // item; the brief and other notices are not counted.
  const input = { model, notices, host: null, held: [held('mac'), held('mini')], stranded: [stranded()] }
  assert.equal(needsYouItemCount(input), 10)
})

test('A host picked on the screen counts only its own notices and held threads', () => {
  const model = buildNeedsYou({ now: NOW, chats: [] })
  const notices = { mac: [notice('reminder'), notice('incident')], mini: [notice('reminder')] }
  const input = { model, notices, host: 'mini', held: [held('mac')], stranded: [] }
  assert.equal(needsYouItemCount(input), 1)
  assert.equal(needsYouItemCount({ ...input, notices: {}, host: null, held: [] }), 0)
})

test('Waiting groups items as Decide, Failed, Ready for review and Gone quiet, in that order', () => {
  const model = buildNeedsYou({
    now: NOW,
    chats: [
      chat({ status: 'failed' }),
      chat({ status: 'needs-input', inputSummary: { count: 1, approvals: 1, connectors: 0, requests: [] } }),
    ],
    quiet: [{ computerId: 'mac', item: quietItem() }],
  })
  const notices = { mac: [notice('incident'), notice('reminder'), notice('artifact', { artifactId: 'p' })] }
  const items = triageItems({ model, notices, host: null, held: [held('mac')], stranded: [stranded()] })
  const groups = triageGroups(items)
  assert.deepEqual(
    groups.map(({ group, items: rows }) => [group, rows.map((item) => item.place)]),
    [
      ['decide', ['approvals', 'held', 'reminders']],
      ['failed', ['stranded', 'incidents', 'failed']],
      ['review', ['pages']],
      ['quiet', ['quiet']],
    ],
  )
})

test('Items in Later leave Waiting and its count until they come back', () => {
  const model = buildNeedsYou({ now: NOW, chats: [] })
  const reminder = notice('reminder')
  const one = held('mac')
  const lost = stranded()
  const input = { model, notices: { mac: [reminder] }, host: null, held: [one], stranded: [lost] }
  const kept = new Set([
    `mac|notice:${reminder.id}|${reminder.at}`,
    `mac|held:${one.held.taskId}|uncommitted:archive`,
    `mac|stranded:away:${lost.copy.taskId}|`,
  ])
  const later = (host, key, fingerprint) => kept.has(`${host}|${key}|${fingerprint}`)
  assert.equal(needsYouItemCount({ ...input, later }), 0)
  // The reminder changed (a new time): it is back.
  const again = { ...reminder, at: NOW + 1 }
  assert.equal(needsYouItemCount({ ...input, notices: { mac: [again] }, later }), 1)
  // What Later keeps names the host that keeps it; a stranded thread's is a host that can continue it.
  assert.deepEqual(
    triageItems(input)
      .map((item) => `${item.later.host}|${item.later.key}`)
      .sort(),
    [`mac|held:${one.held.taskId}`, `mac|notice:${reminder.id}`, `mac|stranded:away:${lost.copy.taskId}`].sort(),
  )
})

test('Waiting lists every row the badge counts: a low disk and a thread waiting on an approval, on every host or one', () => {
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
    quiet: null,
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

test('What an agent is stopped on until the person answers has no Later; a failure and a gone quiet mail do', () => {
  const asking = chat({ status: 'needs-input', inputSummary: { count: 1, approvals: 1, requests: [] } })
  const model = buildNeedsYou({
    now: NOW,
    chats: [asking, chat({ status: 'failed' })],
    quiet: [
      { computerId: 'mac', item: quietItem() },
      { computerId: 'mac', item: quietItem({ kind: 'thread', blocker: 'approval' }) },
    ],
  })
  const items = triageItems({ model, notices: {}, host: null, held: [], stranded: [] })
  const laterOf = (match) => items.filter(match).map((item) => item.later !== null)
  assert.deepEqual(
    laterOf((item) => item.kind === 'row' && item.row.chat?.taskId === asking.taskId),
    [false],
  )
  assert.deepEqual(
    laterOf((item) => item.kind === 'row' && item.row.kind === 'failure'),
    [true],
  )
  assert.deepEqual(laterOf((item) => item.kind === 'quiet').sort(), [false, true])
})
