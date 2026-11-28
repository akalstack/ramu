import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readLocalCommit, writeLocalCommit } from '../src/storage/localCommit.ts'

const memory = () => {
  const slots = [null, null]
  return {
    slots,
    read: (slot) => slots[slot],
    write: (slot, value) => {
      slots[slot] = value
    },
  }
}
test('commits the saved library and active draft together, preserving a previous complete profile', () => {
  const storage = memory()
  assert.equal(readLocalCommit(storage), null)
  const active = { drafts: { text: 'work', saved: [] }, outbox: [] }
  const saved = { drafts: { text: '', saved: [{ text: 'work' }] }, outbox: [] }
  writeLocalCommit(storage, active)
  writeLocalCommit(storage, saved)
  assert.deepEqual(readLocalCommit(storage), saved)
  assert.deepEqual(JSON.parse(storage.slots[0]).data, active)
  assert.deepEqual(JSON.parse(storage.slots[1]).data, saved)
})
test('recovers the latest complete slot after an interrupted write without discarding saved work', () => {
  const storage = memory()
  writeLocalCommit(storage, { drafts: { saved: ['important work'] } })
  const broken = {
    ...storage,
    write: (slot, value) => {
      storage.slots[slot] = value.slice(0, -5)
    },
  }
  assert.throws(() => writeLocalCommit(broken, { drafts: { saved: [] } }), /finish saving/)
  assert.deepEqual(readLocalCommit(storage), { drafts: { saved: ['important work'] } })
  writeLocalCommit(storage, { drafts: { saved: ['important work'], active: 'urgent' } })
  assert.equal(readLocalCommit(storage).drafts.active, 'urgent')
})
test('storage denial keeps the last committed source and lets the caller keep its current composer', () => {
  const storage = memory()
  writeLocalCommit(storage, { drafts: { active: 'original' } })
  assert.throws(
    () =>
      writeLocalCommit(
        {
          ...storage,
          write: () => {
            throw new Error('quota')
          },
        },
        { drafts: {} },
      ),
    /quota/,
  )
  assert.deepEqual(readLocalCommit(storage), { drafts: { active: 'original' } })
})
test('unknown versions or irrecoverably corrupt data block writes rather than resetting the library', () => {
  const storage = memory()
  storage.slots[0] = '{broken'
  assert.throws(() => readLocalCommit(storage), /kept for recovery/)
  assert.throws(() => writeLocalCommit(storage, {}), /kept for recovery/)
  assert.equal(storage.slots[0], '{broken')
  storage.slots[0] = JSON.stringify({ version: 2, revision: 10, data: { saved: 'future' } })
  assert.throws(() => writeLocalCommit(storage, {}), /newer Ramu/)
  assert.equal(JSON.parse(storage.slots[0]).version, 2)
})

test('the saving writer keeps the recovery slot, reads both slots only once, and checks a write by its size', async () => {
  const { localCommitWriter } = await import('../src/storage/localCommit.ts')
  const storage = memory()
  writeLocalCommit(storage, { drafts: { active: 'original' } })
  let reads = 0
  let complete
  const asyncStorage = {
    read: async (slot) => {
      reads++
      return storage.read(slot)
    },
    write: (slot, value) =>
      new Promise((resolve) => {
        complete = () => {
          storage.write(slot, value)
          resolve()
        }
      }),
    size: async (slot) => (storage.slots[slot] === null ? null : Buffer.byteLength(storage.slots[slot])),
  }
  const save = localCommitWriter(asyncStorage)
  const pending = save(JSON.stringify({ drafts: { active: 'new – ünïcode' } }))
  await new Promise((resolve) => setTimeout(resolve, 0))
  // Until the native write finishes, the last commit is still what reads find.
  assert.equal(readLocalCommit(storage).drafts.active, 'original')
  complete()
  await pending
  assert.equal(readLocalCommit(storage).drafts.active, 'new – ünïcode')
  const second = save(JSON.stringify({ drafts: { active: 'newer' } }))
  await new Promise((resolve) => setTimeout(resolve, 0))
  complete()
  await second
  assert.equal(readLocalCommit(storage).drafts.active, 'newer')
  assert.equal(reads, 2, 'both slots are read once, for the first save only')
  // A write cut short is caught by its size, and the commit before it stays readable.
  const cut = localCommitWriter({
    ...asyncStorage,
    write: async (slot, value) => storage.write(slot, value.slice(0, -3)),
  })
  await assert.rejects(cut(JSON.stringify({ drafts: {} })), /finish saving/)
  assert.equal(readLocalCommit(storage).drafts.active, 'newer')
  const failing = localCommitWriter({
    ...asyncStorage,
    write: async () => {
      throw Error('disk full')
    },
  })
  await assert.rejects(failing(JSON.stringify({ drafts: {} })), /disk full/)
  assert.equal(readLocalCommit(storage).drafts.active, 'newer')
})
