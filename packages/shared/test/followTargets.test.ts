import { expect, it } from 'vitest'
import type { Task } from '../src/types'
import { followTargets, reportsBackTo, reportsHere } from '../src/workspace/followTargets'

const task = (id: string, extra: Partial<Task> = {}): Task =>
  ({ id, title: id.toUpperCase(), status: 'idle', lastActiveAt: 0, ...extra }) as Task
const startedBy = (taskId: string) => ({ startedFrom: { groupId: 'g', taskId, title: taskId.toUpperCase() } })

it('names the thread that started it, then those following it, once each', () => {
  expect(reportsBackTo(task('a'))).toEqual([])
  expect(
    reportsBackTo(
      task('a', {
        ...startedBy('s'),
        followedBy: [
          { taskId: 's', title: 'S' },
          { taskId: 'f', title: 'F' },
        ],
      }),
    ),
  ).toEqual([
    { taskId: 's', title: 'S' },
    { taskId: 'f', title: 'F' },
  ])
  // Another host's agent started it: there is no thread here to stop reporting to.
  expect(
    reportsBackTo(task('a', { startedFrom: { groupId: 'g', taskId: 'far', title: 'F', host: 'Laptop' } })),
  ).toEqual([])
})

it('offers the person’s chats first, then other open threads, never one that would report back to it', () => {
  const me = task('me', { ...startedBy('starter') })
  const tasks = [
    me,
    task('starter'),
    task('telegram', { channel: { id: 'tg', name: 'Telegram' }, lastActiveAt: 5 }),
    task('inapp', { channel: { id: 'in-app', name: 'Ramu', inApp: true }, lastActiveAt: 1 }),
    task('old', { lastActiveAt: 1 }),
    task('new', { lastActiveAt: 9 }),
    task('gone', { status: 'archived' }),
    task('child', { ...startedBy('me') }),
    task('grandchild', { ...startedBy('child') }),
    task('follows-me', { followedBy: [{ taskId: 'me', title: 'ME' }] }),
  ]
  const targets = followTargets(me, tasks)
  expect(targets.chats.map((entry) => entry.id)).toEqual(['inapp', 'telegram'])
  expect(targets.threads.map((entry) => entry.id)).toEqual(['new', 'old'])
})

it('says whether a thread still reports to the one showing its report', () => {
  const thread = { startedFrom: { groupId: 'g', taskId: 'starter', title: 'Plan' } }
  expect(reportsHere(thread, 'starter')).toBe(true)
  expect(reportsHere({ followedBy: [{ taskId: 'chat', title: 'Chat' }] }, 'chat')).toBe(true)
  expect(reportsHere(thread, 'chat')).toBe(false)
  expect(reportsHere({}, 'chat')).toBe(false)
  expect(reportsHere(thread, undefined)).toBe(false)
})
