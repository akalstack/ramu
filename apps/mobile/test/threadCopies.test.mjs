import { test } from 'node:test'
import assert from 'node:assert/strict'
import { threadCopies } from '../src/storage/threadCopies.ts'

/** A phone's disk: files and the saved profile, which outlive the app, and a step at which it is closed. */
function disk() {
  const files = new Map()
  const state = { profile: null, steps: 0, stopAt: Infinity, wrote: [], failWrite: null }
  const step = () => {
    if (++state.steps > state.stopAt) throw new Error('closed')
  }
  let count = 0
  const open = () => {
    const copies = threadCopies(
      {
        read: (name) => files.get(name) ?? null,
        write: async (name, text) => {
          step()
          if (state.failWrite?.()) throw new Error('disk full')
          // A write cut short leaves part of a file.
          files.set(name, text.slice(0, 3))
          step()
          files.set(name, text)
          state.wrote.push(name)
        },
        remove: (name) => {
          step()
          files.delete(name)
        },
        list: () => [...files.keys()],
      },
      () => `copy-${++count}`,
    )
    const saveProfile = (plan) => async () => {
      step()
      state.profile = JSON.stringify(plan.chats)
    }
    return {
      copies,
      load: () => copies.restore(JSON.parse(state.profile ?? '[]')),
      save: (chats, only) => {
        const plan = copies.plan(chats)
        return copies.commit(plan, saveProfile(plan), only)
      },
    }
  }
  return { files, state, open }
}
const thread = (id, ...items) => ({ id, title: `Thread ${id}`, items })
const row = (text) => ({ kind: 'text', text })

test('threads come back as they were saved, and only one that changed is written again', async () => {
  const { state, files, open } = disk()
  const a = thread('a', row('One'))
  const b = thread('b', row('Two'))
  const app = open()
  await app.save([a, b, thread('empty')])
  assert.equal(state.wrote.length, 2)
  // Its title changed and its rows did not.
  await app.save([{ ...a, title: 'Renamed' }, b, thread('empty')])
  assert.equal(state.wrote.length, 2)
  const next = { ...b, items: [...b.items, row('Three')] }
  await app.save([a, next, thread('empty')])
  assert.equal(state.wrote.length, 3)
  const again = open()
  const loaded = again.load()
  assert.deepEqual(loaded, [a, next, thread('empty')])
  // Opening the app does not make it write them all again.
  await again.save(loaded)
  assert.equal(state.wrote.length, 3)
  // Copies nothing names are gone.
  await again.save(loaded)
  assert.equal(files.size, 2)
})

test('the app closed at any step of a save opens with every thread whole, before or after that save', async () => {
  const before = [thread('a', row('A1')), thread('b', row('B1')), thread('gone', row('Old'))]
  const after = [thread('a', row('A1'), row('A2')), before[1], thread('new', row('N1'))]
  for (let stopAt = 0; ; stopAt++) {
    const { state, open } = disk()
    const app = open()
    await app.save(before)
    state.steps = 0
    state.stopAt = stopAt
    const closed = await app.save(after).then(
      () => false,
      () => true,
    )
    state.stopAt = Infinity
    const reopened = open()
    const loaded = reopened.load()
    assert.ok(
      [before, after].some((threads) => JSON.stringify(threads) === JSON.stringify(loaded)),
      `closed at step ${stopAt}: ${JSON.stringify(loaded)}`,
    )
    // And it saves again from there.
    await reopened.save(after)
    assert.deepEqual(open().load(), after)
    if (!closed) {
      assert.ok(stopAt > 4)
      return
    }
  }
})

test('a save that fails names nothing unwritten, and the next one saves everything', async () => {
  const { state, open } = disk()
  const app = open()
  const first = [thread('a', row('A1'))]
  await app.save(first)
  const second = [thread('a', row('A1'), row('A2'))]
  state.failWrite = () => true
  // The second is planned before the first has failed, so it counts on a file that will not be there.
  const results = await Promise.allSettled([
    app.save(second),
    Promise.resolve().then(() => app.save([{ ...second[0], title: 'Later' }])),
  ])
  assert.ok(results.every((result) => result.status === 'rejected'))
  assert.deepEqual(open().load(), first)
  state.failWrite = null
  await app.save(second)
  assert.deepEqual(open().load(), second)
})

test('saves that wait for each other keep what the later one needs', async () => {
  const { open } = disk()
  const app = open()
  const a1 = thread('a', row('A1'))
  const b = thread('b', row('B'))
  const a2 = thread('a', row('A1'), row('A2'))
  // As the store does: each is planned as it is asked for, and they are written one after another.
  let queue = Promise.resolve()
  const later = []
  for (const chats of [[a1, b], [a2, b], [a2], [a2, b]]) {
    const plan = app.copies.plan(chats)
    later.push(() => app.copies.commit(plan, async () => void (saved = JSON.stringify(plan.chats))))
  }
  let saved
  for (const commit of later) queue = queue.then(commit)
  await queue
  assert.deepEqual(
    JSON.parse(saved).map((chat) => chat.id),
    ['a', 'b'],
  )
  assert.deepEqual(app.copies.restore(JSON.parse(saved)), [a2, b])
})

test('the profile before the last still has its threads, unless a host was removed', async () => {
  const { state, files, open } = disk()
  const app = open()
  await app.save([thread('a', row('A1')), thread('secret', row('Removed host'))])
  const older = state.profile
  await app.save([thread('a', row('A1'), row('A2'))])
  assert.deepEqual(
    open()
      .copies.restore(JSON.parse(older))
      .map((chat) => chat.items.length),
    [1, 1],
  )
  await app.save([thread('a', row('A1'), row('A2'))], true)
  assert.ok(![...files.values()].some((text) => text.includes('Removed host')))
  assert.equal(files.size, 1)
})

test('a copy that is missing or damaged opens its thread without rows, and the rest as they were', async () => {
  const { files, open } = disk()
  const app = open()
  await app.save([thread('a', row('A')), thread('b', row('B')), thread('c', row('C'))])
  const [first, second] = files.keys()
  files.delete(first)
  files.set(second, '[{"kind"')
  const reopened = open()
  const loaded = reopened.load()
  assert.deepEqual(
    loaded.map((chat) => chat.items.length),
    [0, 0, 1],
  )
  assert.ok(loaded.every((chat) => !('copy' in chat)))
  // Read again from their host, they are saved again.
  await reopened.save([thread('a', row('A')), thread('b', row('B')), loaded[2]])
  assert.deepEqual(
    open()
      .load()
      .map((chat) => chat.items.length),
    [1, 1, 1],
  )
})

test('a profile from before opens as it is, and an older app can open this one', async () => {
  const { state, open } = disk()
  const old = [thread('a', row('A')), thread('b')]
  state.profile = JSON.stringify(old)
  const app = open()
  assert.deepEqual(app.load(), old)
  await app.save(app.load())
  // An older app reads every thread's rows as a list, so it must find one.
  for (const chat of JSON.parse(state.profile)) assert.deepEqual(chat.items, [])
  assert.deepEqual(open().load(), old)
})

test('a long thread is saved as one piece of text, written between pauses rather than all at once', async () => {
  const files = new Map()
  let pauses = 0
  const copies = threadCopies(
    {
      read: (name) => files.get(name) ?? null,
      write: async (name, text) => void files.set(name, text),
      remove: (name) => files.delete(name),
      list: () => [...files.keys()],
    },
    () => 'long',
    async () => {
      pauses++
    },
  )
  const rows = Array.from({ length: 1_000 }, (_, n) => ({ kind: 'text', text: `Row ${n} “quoted” \n` }))
  const long = thread('long', ...rows)
  const plan = copies.plan([long])
  // Rows are planned as they are and turned into text only as they are written.
  assert.equal(files.size, 0)
  await copies.commit(plan, async () => {})
  assert.equal(files.get('long'), JSON.stringify(rows))
  assert.ok(pauses >= 3, `${pauses} pauses`)
  assert.deepEqual(copies.restore([{ id: 'long', copy: 'long', items: [] }])[0].items, rows)
})
