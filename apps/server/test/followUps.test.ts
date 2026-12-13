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
  ).followUp
  expect(made.label).toBe('Verify, then push')
  expect(followUps.list('chat')).toMatchObject([{ id: made.id, label: 'Verify, then push', threadIds: ['a', 'b'] }])
  expect(followUps.add('chat', 'No label here. More.', ['c'], []).followUp).not.toHaveProperty('label')
})

it('keeps a fired follow-up ticked, by its label or a short one made from its note, while others wait', () => {
  const first = followUps.add('chat', 'Check the commits, then say so.', ['a'], []).followUp
  const second = followUps.add('chat', 'Push everything', ['b', 'c'], [], 'Push').followUp
  expect(followUps.reported('chat', 'a', never).map((due) => due.id)).toEqual([first.id])
  expect(followUps.done('chat')).toMatchObject([{ id: first.id, label: 'Check the commits', threadIds: ['a'] }])
  expect(followUps.list('chat').map((entry) => entry.id)).toEqual([second.id])
  followUps.reported('chat', 'b', never)
  followUps.reported('chat', 'c', never)
  expect(followUps.done('chat').map((entry) => entry.label)).toEqual(['Check the commits', 'Push'])
  expect(followUps.list('chat')).toEqual([])
})

it('updates the follow-up on the same threads instead of adding another', () => {
  const first = followUps.add('chat', 'Verify on main.', ['a', 'b'], [], 'Verify').followUp
  followUps.reported('chat', 'a', never)
  const again = followUps.add('chat', 'Verify on main, then push.', ['b', 'a', 'b'], [])
  expect(again.updated).toMatchObject({ id: first.id, note: 'Verify on main.' })
  expect(again.replaced).toEqual([])
  expect(again.followUp).toMatchObject({ id: first.id, note: 'Verify on main, then push.', reported: ['a'] })
  expect(again.followUp).not.toHaveProperty('label')
  expect(followUps.list('chat')).toEqual([again.followUp])
})

it('replaces the follow-ups still waiting on threads a new one covers, and leaves the others', () => {
  const one = followUps.add('chat', 'Check a.', ['a'], []).followUp
  const two = followUps.add('chat', 'Check b and c.', ['b', 'c'], []).followUp
  const other = followUps.add('chat', 'Check d.', ['d'], []).followUp
  followUps.reported('chat', 'b', never)
  const wide = followUps.add('chat', 'Sum up a, b and c.', ['a', 'b', 'c'], [], 'Sum up')
  expect(wide.updated).toBeUndefined()
  expect(wide.replaced.map((entry) => entry.id).sort()).toEqual([one.id, two.id].sort())
  expect(wide.followUp.reported).toEqual(['b'])
  expect(followUps.list('chat').map((entry) => entry.id)).toEqual([other.id, wide.followUp.id])
  // Fewer threads than one still waiting is a follow-up of its own.
  expect(followUps.add('chat', 'Check c.', ['c'], []).replaced).toEqual([])
  expect(followUps.list('chat')).toHaveLength(3)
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
  const made = followUps.add('chat', 'One', ['a'], []).followUp
  followUps.cancel(made.id, 'chat')
  followUps.add('chat', 'Two', ['b'], [])
  expect(followUps.drop('chat', 'b', never).cancelled).toHaveLength(1)
  expect(followUps.done('chat')).toEqual([])
})
