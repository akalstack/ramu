import { afterEach, beforeEach, expect, it } from 'vitest'
import { FollowUps } from '../src/background/followUps'
import { openDb, type Db } from '../src/db'

let db: Db
let followUps: FollowUps
const never = () => false

beforeEach(() => {
  db = openDb(':memory:')
  db.exec(
    "INSERT INTO projects (id, name, created_at) VALUES ('p', 'Project', 0); INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES ('chat', 'p', 'Chat', 'current', 'idle', 0)",
  )
  followUps = new FollowUps(db, () => {})
})
afterEach(() => db.close())

it('keeps the label for the person beside the note for the agent', () => {
  const made = followUps.add(
    'chat',
    'Verify each commit is on main, then push.',
    ['a', 'b'],
    [],
    '  Verify, then push ',
  )
  expect(made.label).toBe('Verify, then push')
  expect(followUps.list('chat')).toMatchObject([{ id: made.id, label: 'Verify, then push', threadIds: ['a', 'b'] }])
  expect(followUps.add('chat', 'No label here. More.', ['c'], [])).not.toHaveProperty('label')
})

it('keeps a fired follow-up ticked, by its label or the first sentence of its note, while others wait', () => {
  const first = followUps.add('chat', 'Check the commits. Then say so.', ['a'], [])
  const second = followUps.add('chat', 'Push everything', ['a', 'b'], [], 'Push')
  expect(followUps.reported('chat', 'a', never).map((due) => due.id)).toEqual([first.id])
  expect(followUps.done('chat')).toMatchObject([{ id: first.id, label: 'Check the commits', threadIds: ['a'] }])
  expect(followUps.list('chat').map((entry) => entry.id)).toEqual([second.id])
  followUps.reported('chat', 'b', never)
  expect(followUps.done('chat').map((entry) => entry.label)).toEqual(['Check the commits', 'Push'])
  expect(followUps.list('chat')).toEqual([])
})

it('forgets fired follow-ups after an hour, and when a new plan starts with nothing left waiting', () => {
  followUps.add('chat', 'One', ['a'], [])
  followUps.reported('chat', 'a', never)
  expect(followUps.done('chat')).toHaveLength(1)
  expect(followUps.done('chat', Date.now() + 61 * 60_000)).toEqual([])
  followUps.add('chat', 'Two', ['b'], [])
  expect(followUps.done('chat')).toEqual([])
})

it('ticks nothing for a follow-up the person cancelled or whose only thread stopped reporting', () => {
  const made = followUps.add('chat', 'One', ['a'], [])
  followUps.cancel(made.id, 'chat')
  followUps.add('chat', 'Two', ['b'], [])
  expect(followUps.drop('chat', 'b', never).cancelled).toHaveLength(1)
  expect(followUps.done('chat')).toEqual([])
})
