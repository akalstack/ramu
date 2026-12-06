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

it('ignores helpers, and clears a deleted thread', () => {
  const { notices } = make()
  notices.observe({ ...session, parentId: 'root' }, { kind: 'state', state: 'failed' })
  expect(notices.list()).toHaveLength(0)
  notices.observe(session, { kind: 'state', state: 'failed' })
  expect(notices.list()).toHaveLength(1)
  notices.forgetTask('t1')
  expect(notices.list()).toHaveLength(0)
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
