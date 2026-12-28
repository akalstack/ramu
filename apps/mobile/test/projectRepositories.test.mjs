import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { projectRepositories } = appModule('runtime/projectRepositories')

const project = (host, id, name) => ({ id: `${host}:${id}`, computerId: host, name, kind: 'repo', repos: [] })
const chat = (host, id, projectId, extra = {}) => ({
  id: `${host}:${id}`,
  taskId: id,
  computerId: host,
  projectId,
  status: 'idle',
  lastActiveAt: 1,
  ...extra,
})

test('a project lists what its Context holds and its threads used before the rest of its own host', () => {
  const store = {
    projects: [
      project('a', 'api', 'API'),
      project('a', 'app', 'App'),
      project('a', 'web', 'Web'),
      project('b', 'x', 'X'),
    ],
    chats: [
      chat('a', 'trip', 'no-project', {
        context: {
          items: [
            { kind: 'repository', id: 'api' },
            { kind: 'folder', path: '/home/me/notes', ctx: 'folder:trip:1' },
          ],
          removed: [],
        },
      }),
      chat('a', 'fix', 'a:web', { startedFrom: { groupId: 'g', taskId: 'trip', title: 'Trip' } }),
      // A thread of the same id on another host is not this project's.
      chat('b', 'other', 'b:x', { startedFrom: { groupId: 'g', taskId: 'trip', title: 'Trip' } }),
    ],
  }
  const groups = projectRepositories(store, 'a', 'trip')
  assert.deepEqual(
    [...groups.context].map((place) => (place.kind === 'folder' ? place.path : place.repository.id)),
    ['web', 'api', '/home/me/notes'],
  )
  assert.deepEqual(
    [...groups.others].map(({ id }) => id),
    ['app'],
  )
})
