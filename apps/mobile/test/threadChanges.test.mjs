import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { readThreadChanges } = appModule('runtime/threadChanges')

const host =
  (reviews, entries = []) =>
  async (method) =>
    ({
      'reviews.list': reviews,
      'tasks.bindings': [{ repoId: 'r', setupState: 'ready' }],
      'git.status': { entries },
      'git.lineStats': { added: 7, removed: 1 },
    })[method]
const thread = { taskId: 't', sessionId: 's', status: 'running' }
const review = (addedLines) => ({ taskId: 't', files: [{ addedLines, removedLines: 2 }, { binary: true }] })

test('the newest review with files is what Review changes opens', async () => {
  assert.deepEqual(await readThreadChanges(host([review(40), review(900)]), thread), {
    added: 40,
    removed: 2,
    screen: '/chat/[id]/changes',
  })
})

test('a thread with no review offers its uncommitted checkout in Source Control', async () => {
  assert.deepEqual(await readThreadChanges(host([], [{ path: 'a.ts' }]), thread), {
    added: 7,
    removed: 1,
    screen: '/chat/[id]/scm',
  })
})

test('nothing to review shows no button', async () => {
  assert.equal(await readThreadChanges(host([]), thread), null)
  assert.equal(await readThreadChanges(host([], [{ path: 'a.ts' }]), { ...thread, status: 'archived' }), null)
})

test('a chat offers only what its agent changed, never its checkout', async () => {
  const chat = { ...thread, projectId: 'no-project', channel: { id: 'ramu-chat', name: 'Chat', inApp: true } }
  assert.equal(await readThreadChanges(host([], [{ path: 'a.ts' }]), chat), null)
  assert.equal((await readThreadChanges(host([review(3)]), chat)).screen, '/chat/[id]/changes')
})
