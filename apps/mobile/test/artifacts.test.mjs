import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pageCopy, queueCall, queuedCalls, savePageCopy, syncCalls } from '../src/runtime/artifacts.ts'

const memory = () => {
  const data = new Map()
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
}

test('a saved copy is kept per host and artifact', () => {
  const storage = memory()
  const document = { reference: { id: 'p', version: 2 }, html: '<p>x</p>', preview: null }
  savePageCopy(storage, 'h', 'p', document)
  assert.deepEqual(pageCopy(storage, 'h', 'p'), document)
  assert.equal(pageCopy(storage, 'other', 'p'), null)
})

test('offline calls sync in order, keep conflicts aside and stop when the host is away again', async () => {
  const storage = memory()
  for (const id of ['a', 'b', 'c']) queueCall(storage, 'h', 'p', { id, method: 'records.add', args: [id], at: 1 })
  const first = await syncCalls(
    storage,
    'h',
    'p',
    async (call) => {
      if (call.id === 'b') throw new Error('Record not saved: amount is required.')
      if (call.id === 'c') throw new Error('offline')
      return call.id
    },
    (error) => !String(error).includes('offline'),
  )
  assert.equal(first.sent, 1)
  assert.deepEqual(
    first.conflicts.map((entry) => entry.call.id),
    ['b'],
  )
  assert.deepEqual(
    queuedCalls(storage, 'h', 'p').map((call) => call.id),
    ['c'],
  )
  const second = await syncCalls(
    storage,
    'h',
    'p',
    async (call) => call.id,
    () => true,
  )
  assert.equal(second.sent, 1)
  assert.deepEqual(queuedCalls(storage, 'h', 'p'), [])
})

test('publishing makes an artifact with records or a model a project, and updates a site already live', async () => {
  const { publishChoice } = await import('../src/runtime/artifacts.ts')
  const live = { target: 'github-pages', url: 'https://me.github.io/a', version: 2, at: 1 }
  assert.deepEqual(publishChoice({ capabilities: { records: {} }, version: 1 }), { kind: 'project' })
  assert.deepEqual(publishChoice({ capabilities: { ai: {} }, version: 1 }), { kind: 'project' })
  assert.deepEqual(publishChoice({ capabilities: {}, version: 1 }), { kind: 'publish', update: false, outdated: false })
  assert.deepEqual(publishChoice({ capabilities: {}, version: 2, published: live }), {
    kind: 'publish',
    update: true,
    outdated: false,
  })
  assert.deepEqual(publishChoice({ capabilities: {}, version: 3, published: live }), {
    kind: 'publish',
    update: true,
    outdated: true,
  })
})

test('the artifact screen publishes after saying the site is public, and duplicates', async () => {
  const { readFileSync } = await import('node:fs')
  const screen = readFileSync(new URL('../src/app/artifact/[computer]/[id].tsx', import.meta.url), 'utf8')
  assert.match(screen, /<ArtifactMenu/)
  const menu = readFileSync(new URL('../src/components/ArtifactActions.tsx', import.meta.url), 'utf8')
  assert.match(menu, /'artifacts\.duplicate'/)
  assert.match(screen, /<PublishSheet/)
  const sheet = readFileSync(new URL('../src/components/ArtifactPublish.tsx', import.meta.url), 'utf8')
  assert.match(sheet, /say\('The site is public: anyone with its address can open it, without Ramu\.'\)/)
  assert.match(sheet, /'artifacts\.publish', page\.id/)
})

/** The steps of a delete, recorded; the host is reachable and the person agrees unless a test says otherwise. */
const deleting = ({ refusals = [], agree = true, fail = null } = {}) => {
  const seen = []
  return {
    seen,
    steps: {
      refusal: () => refusals.shift() ?? null,
      confirm: async () => (seen.push('confirm'), agree),
      remove: async () => {
        seen.push('remove')
        if (fail) throw fail
      },
      removed: () => seen.push('removed'),
      refused: (why) => seen.push(why),
      failed: (error) => seen.push(error.message),
    },
  }
}

test('an artifact is deleted only after the person agrees and the host says it is gone', async () => {
  const { deleteArtifact } = await import('../src/runtime/artifacts.ts')
  const run = async (options) => {
    const { seen, steps } = deleting(options)
    await deleteArtifact(steps)
    return seen
  }
  assert.deepEqual(await run(), ['confirm', 'remove', 'removed'])
  assert.deepEqual(await run({ agree: false }), ['confirm'])
  assert.deepEqual(await run({ fail: new Error('disk full') }), ['confirm', 'remove', 'disk full'])
  // Nothing is asked of a host that is away, or by a device that may only view it.
  assert.deepEqual(await run({ refusals: ['offline'] }), ['offline'])
  assert.deepEqual(await run({ refusals: ['viewer'] }), ['viewer'])
  // It went away while the person read the question.
  assert.deepEqual(await run({ refusals: [null, 'offline'] }), ['confirm', 'offline'])
})

test('a deleted artifact leaves no saved copy or waiting changes on the phone', async () => {
  const { forgetArtifact } = await import('../src/runtime/artifacts.ts')
  const storage = memory()
  savePageCopy(storage, 'h', 'p', { reference: { id: 'p', version: 1 }, html: '<p>x</p>' })
  queueCall(storage, 'h', 'p', { id: 'a', method: 'records.add', args: [], at: 1 })
  forgetArtifact(storage, 'h', 'p')
  assert.equal(pageCopy(storage, 'h', 'p'), null)
  assert.deepEqual(queuedCalls(storage, 'h', 'p'), [])
})

test('a link names a paired computer by this phone’s id or the host’s own', async () => {
  const { linkedComputer } = await import('../src/runtime/artifacts.ts')
  const computers = [{ id: 'phone-1', hostId: 'host-a' }, { id: 'phone-2' }]
  assert.equal(linkedComputer(computers, 'phone-2').id, 'phone-2')
  assert.equal(linkedComputer(computers, 'host-a').id, 'phone-1')
  assert.equal(linkedComputer(computers, 'host-b'), undefined)
})

test('the phone’s list and artifact screen draw their menus from the shared definition', async () => {
  const { readFileSync } = await import('node:fs')
  const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  assert.match(read('components/ArtifactActions.tsx'), /artifactMenu\(\{\s+platform: 'phone'/)
  assert.match(read('components/WorkArtifacts.tsx'), /<ArtifactMenu\s[\s\S]*surface="list"/)
  assert.match(read('app/artifact/[computer]/[id].tsx'), /<ArtifactMenu\s[\s\S]*surface="artifact"/)
})
