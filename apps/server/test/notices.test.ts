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
  notices.raise({ id: 'usage:x', taskId: '', sessionId: '', kind: 'usage', title: 'Plan', body: '', at: 1 })
  notices.settleTask('t1')
  expect(notices.list().map((item) => item.id)).toEqual(['usage:x', 'reminder:r1'])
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

it('syncs model notices without marking hidden ones dismissed, and reports dismissed or cleared ones to read', () => {
  const changed: number[] = []
  const read: string[][] = []
  const notices = new NeedsYouNotices(
    (items) => changed.push(items.length),
    () => 'Fix login',
    (ids) => read.push(ids),
  )
  notices.raise({ id: 'usage:x', taskId: '', sessionId: '', kind: 'usage', title: 'Plan', body: '', at: 10 })
  const modelA = {
    id: 'model:codex:gpt-7',
    taskId: '',
    sessionId: '',
    kind: 'model' as const,
    provider: 'codex' as const,
    model: 'gpt-7',
    title: 'GPT-7',
    body: '',
    at: 20,
  }
  notices.syncKind('model', [modelA])
  expect(notices.list().map((item) => item.id)).toEqual(['model:codex:gpt-7', 'usage:x'])
  expect(read).toEqual([])
  const countAfterSync = changed.length
  // Syncing the same model list again is a no-op.
  notices.syncKind('model', [modelA])
  expect(changed).toHaveLength(countAfterSync)
  // Toggling the setting off hides them without calling read.
  notices.syncKind('model', [])
  expect(notices.list().map((item) => item.id)).toEqual(['usage:x'])
  expect(read).toEqual([])
  // Toggling back on restores them; dismissing or clearing reports their ids to read.
  notices.syncKind('model', [modelA])
  notices.dismiss(modelA.id)
  expect(read).toEqual([[modelA.id]])
  notices.syncKind('model', [modelA])
  notices.clear()
  expect(read.at(-1)).toEqual([modelA.id, 'usage:x'])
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
