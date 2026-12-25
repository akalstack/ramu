import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newChatHost, openingHost } from '../src/runtime/newChatHost.ts'
const computers = [
  { id: 'a', status: 'online' },
  { id: 'b', status: 'offline' },
  { id: 'c', status: 'revoked' },
]
const projects = [
  { id: 'a:p', computerId: 'a' },
  { id: 'b:p', computerId: 'b' },
]
const resolve = (host, project = 'no-project') => newChatHost(host, project, computers, projects, 'no-project')

test('a draft stays bound to its explicit host, including offline standalone drafts', () => {
  assert.equal(resolve('b'), 'b')
  assert.equal(resolve('b', 'b:p'), 'b')
  assert.equal(resolve('a', 'a:p'), 'a')
})
test('a removed or revoked host never falls back to another paired host', () => {
  assert.throws(() => resolve('gone'), /Pair a host/)
  assert.throws(() => resolve('c'), /Pair a host/)
})
test('a project belonging to another host cannot be submitted', () => {
  assert.throws(() => resolve('b', 'a:p'), /repository on this host/)
  assert.throws(() => resolve('b', 'deleted'), /repository on this host/)
})

test('New thread opens on the host its project is on, whichever host was last looked at', () => {
  assert.equal(openingHost({ project: 'b:p' }, projects, 'a'), 'b')
  assert.equal(openingHost({ project: 'a:p' }, projects, 'a'), 'a')
  // A link that names the host is followed: a thread in no project has none to tell its host by.
  assert.equal(openingHost({ computer: 'b', project: 'no-project' }, projects, 'a'), 'b')
  assert.equal(openingHost({}, projects, 'a'), 'a')
  assert.equal(openingHost({ project: 'deleted' }, projects, 'a'), 'a')
  // What it opens on takes the message.
  assert.equal(resolve(openingHost({ project: 'b:p' }, projects, 'a'), 'b:p'), 'b')
})
