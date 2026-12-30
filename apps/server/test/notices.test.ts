import { expect, it } from 'vitest'
import { NeedsYouNotices } from '../src/background/notices'

const session = { id: 's1', taskId: 't1' }
const make = () => {
  const seen: number[] = []
  const notices = new NeedsYouNotices(
    (items) => seen.push(items.length),
    () => 'Fix login',
  )
  return { notices, seen }
}

it('keeps one notice per thread until it is acted on or the thread moves on', () => {
  const { notices, seen } = make()
  notices.observe(session, { kind: 'state', state: 'idle' })
  expect(notices.list()).toHaveLength(0)
  notices.observe(session, { kind: 'state', state: 'running' })
  notices.observe(session, { kind: 'state', state: 'idle' })
  expect(notices.list()).toMatchObject([{ id: 'agent:s1', kind: 'done', title: 'Fix login', body: 'Finished' }])
  notices.observe(session, { kind: 'user', text: 'Now the signup page' })
  notices.observe(session, { kind: 'state', state: 'running' })
  expect(notices.list()).toHaveLength(0)
  notices.observe(session, { kind: 'state', state: 'needs-input' })
  notices.observe(session, { kind: 'state', state: 'needs-input' })
  expect(notices.list()).toHaveLength(1)
  expect(notices.list()[0]).toMatchObject({ kind: 'input' })
  notices.dismiss('agent:s1')
  expect(notices.list()).toHaveLength(0)
  expect(seen.at(-1)).toBe(0)
})

it('keeps the notice through work the agent picks up by itself, and adds none when it ends', () => {
  const { notices } = make()
  notices.observe(session, { kind: 'user', text: 'Fix login' })
  notices.observe(session, { kind: 'state', state: 'running' })
  notices.observe(session, { kind: 'state', state: 'idle' })
  const [done] = notices.list()
  // A background command it started finished and woke it: the same piece of work.
  notices.observe(session, { kind: 'state', state: 'running' })
  notices.observe(session, { kind: 'state', state: 'idle' })
  expect(notices.list()).toEqual([done])
  // Ramu saying the commands it waited on ended is a wake too; asking the person something is news.
  notices.observe(session, {
    kind: 'user',
    text: 'The background commands ended',
    from: { kind: 'ramu', title: 'Background commands ended', continues: true },
  })
  notices.observe(session, { kind: 'state', state: 'running' })
  notices.observe(session, { kind: 'state', state: 'needs-input' })
  expect(notices.list()).toMatchObject([{ kind: 'input' }])
})

it('ignores helpers, and clears a deleted thread', () => {
  const { notices } = make()
  notices.observe({ ...session, parentId: 'root' }, { kind: 'state', state: 'failed' })
  expect(notices.list()).toHaveLength(0)
  notices.observe(session, { kind: 'state', state: 'failed' })
  expect(notices.list()).toHaveLength(1)
  notices.forgetTask('t1')
  expect(notices.list()).toHaveLength(0)
})

it('settles what an archived or done thread said about itself on every device, keeping its reminders', () => {
  const read: string[][] = []
  const notices = new NeedsYouNotices(
    () => {},
    () => 'Fix login',
    (ids) => read.push(ids),
  )
  notices.observe(session, { kind: 'state', state: 'needs-input' })
  notices.raise({ id: 'reminder:r1', taskId: 't1', sessionId: '', kind: 'reminder', title: 'Standup', body: '', at: 1 })
  notices.raise({ id: 'artifact:x', taskId: '', sessionId: '', kind: 'artifact', title: 'Tracker', body: '', at: 1 })
  notices.settleTask('t1')
  expect(notices.list().map((item) => item.id)).toEqual(['artifact:x', 'reminder:r1'])
  // Read, so the phone's push for it clears too.
  expect(read).toEqual([['agent:s1']])
  notices.settleTask('t1')
  expect(read).toHaveLength(1)
})

it('leaves a thread that reports to a chat to that chat, unless it stops on the person', () => {
  const notices = new NeedsYouNotices(
    () => {},
    () => 'Fix login',
    () => {},
    () => {},
    (taskId) => taskId === 't1',
  )
  notices.observe(session, { kind: 'state', state: 'running' })
  notices.observe(session, { kind: 'state', state: 'idle' })
  notices.observe(session, { kind: 'state', state: 'running' })
  notices.observe(session, { kind: 'state', state: 'failed' })
  expect(notices.list()).toHaveLength(0)
  notices.observe(session, { kind: 'state', state: 'running' })
  notices.observe(session, { kind: 'state', state: 'needs-input' })
  expect(notices.list()).toMatchObject([{ id: 'agent:s1', kind: 'input' }])
})

it('lists one event once, however many times it is raised, and clearing it clears it everywhere', () => {
  const { notices, seen } = make()
  const raised: string[] = []
  notices.raised = (notice) => raised.push(notice.id)
  const review = {
    id: 'review:u:abc',
    taskId: '',
    sessionId: '',
    kind: 'review' as const,
    title: '#1 Fix',
    body: 'Review requested from you',
    at: 1,
  }
  notices.raise(review)
  notices.raise({ ...review, at: 2 })
  expect(notices.list()).toHaveLength(1)
  expect(raised).toEqual(['review:u:abc'])
  notices.dismiss(review.id)
  expect(notices.list()).toHaveLength(0)
  expect(seen.at(-1)).toBe(0)
})

it('lists a routine’s run when all of it ended, marked as news only when nothing else told the person', () => {
  const { notices } = make()
  notices.observe(session, { kind: 'state', state: 'running' })
  notices.observe(session, { kind: 'state', state: 'idle' }, { routineRun: true })
  expect(notices.list()).toHaveLength(0)
  notices.runEnded(session, 'done', 'run-1')
  expect(notices.list()).toMatchObject([{ id: 'agent:s1', kind: 'done', body: 'Finished', routineRun: 'run-1' }])
  notices.runEnded(session, 'done')
  expect(notices.list()).toHaveLength(1)
  expect(notices.list()[0]).not.toHaveProperty('routineRun')
  // A failure in a run is a failure at once, as in any thread.
  notices.observe(session, { kind: 'state', state: 'failed' }, { routineRun: true })
  expect(notices.list()).toMatchObject([{ kind: 'failed' }])
})
