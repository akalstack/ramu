import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inProject, projectChoices, threadProjectName } from '../src/runtime/threadProjects.ts'

const projects = [
  { computerId: 'mac', id: 'p1', name: 'Ramu' },
  { computerId: 'server', id: 'p9', name: 'Ramu' },
  { computerId: 'mac', id: 'p2', name: 'Blog' },
  { computerId: 'mac', id: 'p3', name: 'Unused' },
]
const chats = [
  { computerId: 'mac', projectId: 'p1' },
  { computerId: 'server', projectId: 'p9' },
  { computerId: 'mac', projectId: 'p2' },
  { computerId: 'mac', projectId: 'no-project' },
  // The same id on another host is another project.
  { computerId: 'server', projectId: 'p2' },
]

test('the project filter offers each project with threads once by name, alphabetically', () => {
  assert.deepEqual(projectChoices(chats, projects), ['Blog', 'Ramu'])
  assert.equal(threadProjectName(chats[4], projects), undefined)
})

test('a project by name lists its threads on every host; none chosen lists every thread', () => {
  assert.deepEqual(
    chats.filter((chat) => inProject(chat, projects, 'Ramu')),
    [chats[0], chats[1]],
  )
  assert.equal(chats.filter((chat) => inProject(chat, projects, null)).length, chats.length)
})
