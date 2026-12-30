import assert from 'node:assert/strict'
import test from 'node:test'
import { hostOf, phoneStore, transcriptOf, until, wait } from './storeHarness.mjs'
import { appModule } from './tsModule.mjs'

const { startChat } = appModule('runtime/startChat')

const model = { provider: 'codex', model: 'gpt', effort: 'high', settings: { access: 'ask' } }
const row = (id, over = {}) => ({
  id,
  title: 'Fix the pump',
  projectId: 'no-project',
  mode: 'current',
  workspaceId: null,
  status: 'idle',
  createdAt: 5,
  lastActiveAt: 5,
  pinnedAt: null,
  executionState: 'idle',
  branch: '',
  channel: { id: 'ramu-chat', name: '', inApp: true },
  mainSession: null,
  ...over,
})

/** A host that makes projects at once, whose list reads and agent start can be held back until the test lets them go. */
function host(t) {
  const threads = [{ id: 't0', events: transcriptOf(2) }]
  const base = hostOf(threads)
  const state = { made: [], started: [], deleted: new Set(), holdLists: null, holdStart: null, starts: 0, asked: [] }
  const gate = () => {
    let open
    const wait = new Promise((done) => (open = done))
    t.after(() => open())
    return { wait, open }
  }
  return Object.assign(state, {
    gate,
    answer: async (method, args) => {
      if (method === 'tasks.list') {
        state.asked.push(...(args[0]?.keep ?? []))
        // What the host had when it was asked, however late the answer.
        const list = (await base(method, args)).filter((task) => !state.made.includes(task.id))
        const own = state.made
          .filter((id) => !state.deleted.has(id))
          .map((id) => {
            const listed = threads.some((thread) => thread.id === id)
            return row(id, {
              mainSession: listed
                ? { id: `s-${id}`, settings: base('agent.all', [])[0].settings, cursor: 2, lastSeq: 2 }
                : null,
            })
          })
        const held = state.holdLists
        if (held) await held.wait
        return [...list, ...own]
      }
      if (method === 'chats.start') {
        const id = `p${state.made.length + 1}`
        state.made.push(id)
        return { taskId: id }
      }
      if (method === 'thread.start') {
        state.made.push('p1')
        threads.push({ id: 'p1', events: transcriptOf(2) })
        return { task: row('p1', { channel: null, projectId: 'r1' }), session: { id: 's-p1', taskId: 'p1' } }
      }
      if (method === 'agent.start') {
        state.starts++
        const [taskId, , , , , , messageId] = args
        if (!state.started.includes(messageId)) {
          state.started.push(messageId)
          threads.push({ id: taskId, events: transcriptOf(2) })
        }
        if (state.holdStart) await state.holdStart.wait
        return { id: `s-${taskId}`, taskId }
      }
      if (method === 'projects.list') return [{ id: 'r1', name: 'pump', path: '/r1' }]
      if (method === 'repos.list') return [{ id: 'k1', name: 'pump' }]
      if (method === 'tasks.deleted') return state.deleted.has(args[0]) ? { project: true } : null
      if (['chats.setContext', 'chats.chosen', 'tasks.rename', 'issues.attach', 'tasks.delete'].includes(method))
        return null
      return base(method, args)
    },
  })
}
const listed = (phone) => until(() => phone.store.threadReads.h === 'read', 'the list')
const chat = (phone, id) => phone.store.chats.find((entry) => entry.id === id)
const running = (phone, id) =>
  until(() => chat(phone, id)?.sessionId === 's-p1' && !chat(phone, id).pending, 'it to run')
const projects = (phone) => phone.store.chats.filter((entry) => entry.channel?.inApp)

/** Every state the store went through until `work` ended, asked whether the project was on the phone in it. */
async function alwaysThere(phone, id, work) {
  const gone = []
  const timer = setInterval(() => chat(phone, id) || gone.push(Date.now()), 1)
  try {
    await work()
  } finally {
    clearInterval(timer)
  }
  assert.deepEqual(gone, [], 'the project left the phone')
}

test('a list read before a project was made never takes it away when it lands after the start', async (t) => {
  const mac = host(t)
  const phone = await phoneStore(t, { answer: mac.answer })
  await listed(phone)
  const old = (mac.holdLists = mac.gate())
  const reading = phone.store.refresh('h')
  await wait(5)
  mac.holdLists = null
  const id = await startChat(phone.store, 'h', { text: 'Fix the pump', model })
  await running(phone, id)
  await alwaysThere(phone, id, async () => {
    old.open()
    await reading
    await wait(30)
  })
  assert.equal(chat(phone, id).taskId, 'p1')
  assert.equal(projects(phone).length, 1)
})

test('a list read while the project starts leaves it on its page, once, under the id it opened with', async (t) => {
  const mac = host(t)
  const phone = await phoneStore(t, { answer: mac.answer })
  await listed(phone)
  mac.holdStart = mac.gate()
  const id = await startChat(phone.store, 'h', { text: 'Fix the pump', model })
  await until(() => mac.starts === 1, 'the start')
  // The host already lists it, and the answer comes only once it runs.
  const lists = (mac.holdLists = mac.gate())
  const reading = phone.store.refresh('h')
  await wait(5)
  mac.holdLists = null
  mac.holdStart.open()
  await running(phone, id)
  await alwaysThere(phone, id, async () => {
    lists.open()
    await reading
    await wait(30)
  })
  assert.deepEqual(
    projects(phone).map((entry) => entry.id),
    [id],
  )
})

test('a list read before a thread was made never takes it away either', async (t) => {
  const mac = host(t)
  const phone = await phoneStore(t, { answer: mac.answer })
  await listed(phone)
  const old = (mac.holdLists = mac.gate())
  const reading = phone.store.refresh('h')
  await wait(5)
  mac.holdLists = null
  const id = await phone.store.createChat({
    computerId: 'h',
    projectId: 'h:r1',
    mode: 'current',
    text: 'Fix the pump',
    ...model,
  })
  await running(phone, id)
  await alwaysThere(phone, id, async () => {
    old.open()
    await reading
    await wait(30)
  })
  assert.equal(chat(phone, id).taskId, 'p1')
})

test('a project deleted on its host still goes with the next list read after its start', async (t) => {
  const mac = host(t)
  const phone = await phoneStore(t, { answer: mac.answer })
  await listed(phone)
  const id = await startChat(phone.store, 'h', { text: 'Fix the pump', model })
  await running(phone, id)
  // The read that follows a start ends first: the next one asks the host again.
  await phone.store.refresh('h')
  mac.deleted.add('p1')
  const reads = () => phone.asked()['tasks.list'].times
  const before = reads()
  await phone.store.refresh('h')
  if (reads() === before) await phone.store.refresh('h')
  await until(() => !chat(phone, id), 'the deleted project to go', 1000)
  assert.equal(await phone.store.openThread('h', 'p1'), 'project-deleted')
  assert.equal(await phone.store.openThread('h', 'never-was'), 'missing')
})

test('a start the app was closed on goes again by itself and leads to the same project', async (t) => {
  const mac = host(t)
  const first = await phoneStore(t, { answer: mac.answer })
  await listed(first)
  mac.holdStart = mac.gate()
  const id = await startChat(first.store, 'h', { text: 'Fix the pump', model })
  await until(() => mac.starts === 1, 'the start')
  // The host may be asked before the phone has drawn, and so saved, which project it made.
  await until(() => first.store.outbox[0]?.project?.taskId, 'the made project to be saved')
  // The app is closed on it, and opened again.
  const { chats, outbox, drafts } = structuredClone({
    chats: first.store.chats,
    outbox: first.store.outbox,
    drafts: first.store.drafts,
  })
  await first.close()
  mac.holdStart = null
  const phone = await phoneStore(t, { answer: mac.answer, profile: { chats, outbox, drafts } })
  await running(phone, id)
  assert.equal(mac.made.length, 1)
  assert.equal(new Set(mac.started).size, 1)
  assert.equal(projects(phone).length, 1)
})

test('a message saved without its project, as when the app was closed right after sending, still starts it', async (t) => {
  const mac = host(t)
  const first = await phoneStore(t, { answer: () => new Promise(() => {}) })
  const id = await startChat(first.store, 'h', { text: 'Fix the pump', model })
  await until(() => first.store.outbox.length, 'the message')
  const outbox = structuredClone(first.store.outbox).map((item) => ({ ...item, state: 'waiting' }))
  await first.close()
  const phone = await phoneStore(t, { answer: mac.answer, profile: { chats: [], outbox } })
  assert.equal(chat(phone, id).title, 'Fix the pump')
  assert.equal(chat(phone, id).pending, true)
  await running(phone, id)
})

test('an old id this phone made up leads to the project it became, and is never asked of the host', async (t) => {
  const mac = host(t)
  const first = await phoneStore(t, { answer: mac.answer })
  await listed(first)
  const id = await startChat(first.store, 'h', { text: 'Fix the pump', model })
  await running(first, id)
  const drafts = structuredClone(first.store.drafts)
  await first.close()
  // The thread itself was not saved: the list gives it its host's id.
  const phone = await phoneStore(t, { answer: mac.answer, profile: { drafts } })
  await listed(phone)
  const { threadAt } = phone.load('runtime/startedHere')
  assert.equal(threadAt(phone.store, id).taskId, 'p1')
  assert.equal(threadAt(phone.store, 'h:p1').taskId, 'p1')
  assert.equal(threadAt(phone.store, 'h:pending-other'), undefined)
  assert.equal(
    mac.asked.some((asked) => asked.startsWith('pending-')),
    false,
  )
})
