import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chosenProject, projectChoices, threadsInProject } from '../src/runtime/threadProjects.ts'

const repository = 'github.com/acme/garden'
const projects = [
  { computerId: 'server', id: 'p9', name: 'garden-app', repository },
  { computerId: 'mac', id: 'p1', name: 'Garden', repository },
  { computerId: 'mac', id: 'p2', name: 'Blog' },
  { computerId: 'server', id: 'p4', name: 'Blog' },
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

test('the project filter offers a repository on several hosts once, whatever each host calls it', () => {
  assert.deepEqual(projectChoices(chats, projects), ['Blog', 'Garden'])
  assert.deepEqual(projectChoices(chats, [...projects].reverse()), ['Blog', 'Garden'])
})

test('a chosen project lists its threads on every host; none chosen lists every thread', () => {
  assert.deepEqual(threadsInProject(chats, projects, 'Garden'), [chats[0], chats[1]])
  assert.deepEqual(threadsInProject(chats, projects, null), chats)
})

test('its settings open on the host in view when it has the project', () => {
  assert.equal(chosenProject(projects, 'Garden', 'server')?.id, 'p9')
  assert.equal(chosenProject(projects, 'Garden', 'elsewhere')?.id, 'p1')
  assert.equal(chosenProject(projects, null, 'mac'), null)
})
