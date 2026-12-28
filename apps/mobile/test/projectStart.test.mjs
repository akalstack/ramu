import assert from 'node:assert/strict'
import test from 'node:test'
import { hostOf, phoneStore, transcriptOf, until, wait } from './storeHarness.mjs'
import { appModule } from './tsModule.mjs'

const { startChat, takeBackProject, withoutStarting } = appModule('runtime/startChat')
const { newChatContext } = appModule('runtime/newChatContext')
const { projectIssues } = appModule('runtime/issueProject')

const model = { provider: 'codex', model: 'gpt', effort: 'high', settings: { access: 'ask' } }
const issue = { id: 'i4', tracker: 'github', key: 'a/b#4', url: 'https://x.test/4', title: 'Pump leaks' }
const listed = (phone) => until(() => phone.store.threadReads.h === 'read', 'the list')
const asked = (phone, from = 0) =>
  phone.calls
    .slice(from)
    .map((call) => call.method)
    .filter((method) => /^(chats|agent\.start|tasks\.(rename|delete)|issues)/.test(method))
const inApp = (id) => ({
  id,
  title: 'New project',
  projectId: 'no-project',
  channel: { id: 'ramu-chat', name: '', inApp: true },
})

/** A host that makes projects, with each answer held until the test lets it go. */
function projectHost(t, { fail = {} } = {}) {
  const threads = [{ id: 't0', events: transcriptOf(2) }]
  const base = hostOf(threads)
  const made = []
  const held = {}
  const release = {}
  for (const method of ['chats.start', 'agent.start']) held[method] = new Promise((done) => (release[method] = done))
  t.after(() => Object.values(release).forEach((done) => done()))
  return {
    made,
    release: (method) => release[method](),
    answer: async (method, args) => {
      if (method === 'tasks.list') {
        const list = await base(method, args)
        const rows = Array.isArray(list) ? list : list.tasks
        const running = new Set(rows.map((row) => row.id))
        return [
          ...rows.map((row) => (made.includes(row.id) ? { ...row, ...inApp(row.id) } : row)),
          ...made.filter((id) => !running.has(id)).map((id) => ({ ...rows[0], mainSession: null, ...inApp(id) })),
        ]
      }
      if (fail[method]) throw fail[method]
      if (method === 'chats.start') {
        made.push('p1')
        await held[method]
        return { taskId: 'p1' }
      }
      if (method === 'agent.start') {
        await held[method]
        threads.push({ id: 'p1', events: transcriptOf(2) })
        return { id: 's-p1', taskId: 'p1' }
      }
      if (['chats.setContext', 'chats.chosen', 'tasks.rename', 'issues.attach', 'tasks.delete'].includes(method))
        return null
      return base(method, args)
    },
  }
}
const rows = (phone) => phone.store.chats.filter((chat) => chat.channel?.inApp)

test('a new project is on the phone at once, and set up before its agent reads the message', async (t) => {
  const host = projectHost(t)
  const phone = await phoneStore(t, { answer: host.answer })
  await listed(phone)
  const works = [{ kind: 'repository', id: 'garden' }]
  const id = await startChat(phone.store, 'h', {
    text: 'Fix the pump',
    model,
    works,
    issue: { row: { host: 'h', projectId: null, issue }, typed: '', hidden: 'It drips.' },
  })
  await until(() => rows(phone).length === 1, 'its row')
  assert.equal(rows(phone)[0].id, id)
  assert.equal(rows(phone)[0].title, 'Pump leaks')
  assert.equal(rows(phone)[0].pending, true)

  // The host lists it before it answers: still one row, the one that is open.
  await until(() => host.made.length, 'the host to make it')
  host.release('chats.start')
  await until(() => asked(phone).includes('agent.start'), 'the agent to be started')
  await phone.store.refresh('h', true)
  assert.deepEqual(
    rows(phone).map((chat) => chat.id),
    [id],
  )
  assert.deepEqual(asked(phone), ['chats.start', 'chats.setContext', 'tasks.rename', 'agent.start'])
  const start = phone.calls.find((call) => call.method === 'agent.start')
  assert.match(start.args[1], /^Fix the pump\n\n<ramu-context>\nIt drips\./)
  assert.equal(start.args[2].model, 'gpt')

  host.release('agent.start')
  await until(() => rows(phone)[0]?.sessionId === 's-p1' && !rows(phone)[0].pending, 'the project to run')
  assert.deepEqual(
    rows(phone).map((chat) => [chat.id, chat.taskId]),
    [[id, 'p1']],
  )
  await until(() => asked(phone).includes('issues.attach'), 'the issue to be linked')
  assert.deepEqual(phone.calls.find((call) => call.method === 'issues.attach').args, [
    'p1',
    'i4',
    { url: 'https://x.test/4', key: 'a/b#4', tracker: 'github' },
  ])
})

test('two projects sent one after the other are both listed', async (t) => {
  const host = projectHost(t)
  const phone = await phoneStore(t, { answer: host.answer })
  await listed(phone)
  await startChat(phone.store, 'h', { text: 'One', model })
  await startChat(phone.store, 'h', { text: 'Two', model })
  await until(() => rows(phone).length === 2, 'both rows')
  assert.deepEqual(
    rows(phone)
      .map((chat) => chat.title)
      .sort(),
    ['One', 'Two'],
  )
})

test('a project the host refuses waits with its reason, and taking it back leaves none on the host', async (t) => {
  const refusal = Object.assign(new Error('No agent is signed in'), { refused: true })
  const host = projectHost(t, { fail: { 'agent.start': refusal } })
  host.release('chats.start')
  const phone = await phoneStore(t, { answer: host.answer })
  await listed(phone)
  const id = await startChat(phone.store, 'h', { text: 'Fix the pump', attachments: [], model })
  const item = () => phone.store.outbox.find((entry) => entry.chatId === id)
  await until(() => item()?.error, 'the refusal')
  assert.match(item().error, /No agent is signed in/)
  assert.equal(item().project.taskId, 'p1')
  assert.equal(rows(phone).length, 1)
  phone.store.cancelOutbox(item().id)
  await until(() => asked(phone).includes('tasks.delete'), 'the empty project to go')
  assert.equal(
    phone.store.chats.some((chat) => chat.id === id),
    false,
  )
  await wait(0)
})

test('a refused project gives New project back all it was sent with, above what was written since', () => {
  const drafts = { 'h:new:new-chat': 'Another idea' }
  const cancelled = []
  const store = { drafts, setDraft: (key, value) => (drafts[key] = value), cancelOutbox: (id) => cancelled.push(id) }
  const file = { id: 'f1', name: 'pump.png', size: 5, mimeType: 'image/png', path: '' }
  const works = [{ kind: 'repository', id: 'garden' }]
  const from = { row: { host: 'h', projectId: null, issue }, typed: '', hidden: 'It drips.' }
  takeBackProject(store, {
    id: 'm1',
    computerId: 'h',
    text: 'Fix the pump\n\n<ramu-context>\nIt drips.\n</ramu-context>',
    files: [file],
    project: { works, issue: from },
  })
  assert.match(drafts['h:new:new-chat'], /^Fix the pump\n+Another idea$/)
  assert.deepEqual(JSON.parse(drafts['h:new:new-chat:attachments']), [file])
  assert.deepEqual(newChatContext('h'), works)
  assert.deepEqual(projectIssues.get('h'), from)
  assert.deepEqual(cancelled, ['m1'])
})

test('only what is still starting is kept out of the list', () => {
  const chats = [
    { id: 'h:pending-1', taskId: '', title: 'Fix login', computerId: 'h', projectId: 'h:web' },
    { id: 'h:t1', taskId: 't1', title: 'Fix login', computerId: 'h', projectId: 'h:web' },
  ]
  const item = (state) => ({ id: 'm', kind: 'chat', computerId: 'h', chatId: 'h:pending-1', state })
  const tasks = [
    { id: 't1', title: 'Fix login', projectId: 'web' },
    { id: 't2', title: 'Fix login', projectId: 'web' },
    { id: 't3', title: 'Fix login', projectId: 'api' },
  ]
  const ids = (outbox) => withoutStarting(tasks, outbox, chats, 'h').map((task) => task.id)
  assert.deepEqual(ids([item('sending')]), ['t1', 't3'])
  // Not sent yet, so a thread of that name is someone else's.
  assert.deepEqual(ids([item('waiting')]), ['t1', 't2', 't3'])
  assert.deepEqual(ids([]), ['t1', 't2', 't3'])
})
