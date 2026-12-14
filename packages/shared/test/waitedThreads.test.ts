import { describe, expect, it } from 'vitest'
import {
  threadWaitOver,
  waitedOnThread,
  waitedThreadState,
  waitedThreadsLine,
  type WaitedThread,
} from '../src/chat/waitedThreads'
import {
  threadLifecycle,
  type LifecycleFacts,
  type LifecycleTask,
  type LifecycleWait,
  type ThreadLifecycle,
} from '../src/chat/threadLifecycle'

const onThread: LifecycleWait = { on: 'thread', threadId: 'a' }
const thread = (threadId: string, title: string, state: WaitedThread['state'] = 'working'): WaitedThread => ({
  threadId,
  title,
  state,
})

describe('waitedThreadsLine', () => {
  it('says nothing when the thread waits on no thread, or its host sent no list', () => {
    expect(waitedThreadsLine(null, [thread('a', 'Plugins index')])).toBeNull()
    expect(waitedThreadsLine({ on: 'person', why: 'input' }, [thread('a', 'Plugins index')])).toBeNull()
    expect(waitedThreadsLine(onThread, undefined)).toBeNull()
    expect(waitedThreadsLine(onThread, [])).toBeNull()
  })

  it('names the one thread it waits on, muted, cutting a long title', () => {
    expect(waitedThreadsLine(onThread, [thread('a', 'Plugins index')])).toEqual({
      text: 'Waiting on {0}',
      values: { 0: 'Plugins index' },
      tone: 'quiet',
      threads: [thread('a', 'Plugins index')],
    })
    const long = waitedThreadsLine(onThread, [thread('a', 'Move every plugin to the new connector manifest format')])
    expect(long?.values[0]).toBe('Move every plugin to the new co…')
  })

  it('counts several threads at work, muted', () => {
    const line = waitedThreadsLine(onThread, [thread('a', 'One'), thread('b', 'Two', 'waiting')])
    expect(line).toMatchObject({ text: '{0} threads working', values: { 0: 2 }, tone: 'quiet' })
    expect(line?.threads.map((entry) => entry.threadId)).toEqual(['a', 'b'])
  })

  it('counts only the threads still at work, and says nothing once all of them ended', () => {
    const line = waitedThreadsLine(onThread, [
      thread('a', 'One'),
      thread('b', 'Two', 'finished'),
      thread('c', 'Three', 'waiting'),
      thread('d', 'Four', 'stopped'),
    ])
    expect(line).toMatchObject({ text: '{0} threads working', values: { 0: 2 } })
    // The ended ones stay in the list the row opens.
    expect(line?.threads).toHaveLength(4)
    expect(waitedThreadsLine(onThread, [thread('a', 'One', 'finished'), thread('b', 'Two')])).toMatchObject({
      text: 'Waiting on {0}',
      values: { 0: 'Two' },
    })
    expect(waitedThreadsLine(onThread, [thread('a', 'One', 'finished'), thread('b', 'Two', 'stopped')])).toBeNull()
  })

  it('a wait is over once every listed thread ended, and unknown without a list', () => {
    expect(threadWaitOver([thread('a', 'One', 'finished'), thread('b', 'Two', 'stopped')])).toBe(true)
    expect(threadWaitOver([thread('a', 'One', 'finished'), thread('b', 'Two')])).toBe(false)
    expect(threadWaitOver([thread('a', 'One', 'needs-you')])).toBe(false)
    expect(threadWaitOver([thread('a', 'One', 'failed')])).toBe(false)
    expect(threadWaitOver(undefined)).toBe(false)
    expect(threadWaitOver([])).toBe(false)
  })

  it('says which waited thread needs the person, in the needs-you tone, listing it first', () => {
    const line = waitedThreadsLine(onThread, [
      thread('a', 'Docs'),
      thread('b', 'Tests', 'failed'),
      thread('c', 'Plugins index', 'needs-you'),
    ])
    expect(line).toMatchObject({ text: '{0} needs you', values: { 0: 'Plugins index' }, tone: 'need' })
    expect(line?.threads.map((entry) => entry.threadId)).toEqual(['c', 'b', 'a'])
    expect(
      waitedThreadsLine(onThread, [thread('a', 'One', 'needs-you'), thread('b', 'Two', 'needs-you')]),
    ).toMatchObject({ text: '{0} threads need you', values: { 0: 2 }, tone: 'need' })
  })

  it('says which waited thread failed, in the failed tone', () => {
    expect(waitedThreadsLine(onThread, [thread('a', 'Docs'), thread('b', 'Tests', 'failed')])).toMatchObject({
      text: '{0} failed',
      values: { 0: 'Tests' },
      tone: 'bad',
    })
    expect(waitedThreadsLine(onThread, [thread('a', 'One', 'failed'), thread('b', 'Two', 'failed')])).toMatchObject({
      text: '{0} threads failed',
      values: { 0: 2 },
      tone: 'bad',
    })
  })
})

describe('waitedThreadState', () => {
  it('reads a waited thread’s lifecycle as where it stands', () => {
    expect(waitedThreadState({ state: 'running' })).toBe('working')
    expect(waitedThreadState({ state: 'waiting', waiting: { on: 'checks', commands: 1 } })).toBe('working')
    expect(waitedThreadState({ state: 'waiting', waiting: { on: 'person', why: 'approval' } })).toBe('needs-you')
    // A goal the person paused is their own choice, not something asked of them.
    expect(waitedThreadState({ state: 'waiting', waiting: { on: 'person', why: 'goal-paused' } })).toBe('waiting')
    expect(waitedThreadState({ state: 'running', outcome: 'failed' })).toBe('failed')
    expect(waitedThreadState({ state: 'running', outcome: 'stopped' })).toBe('stopped')
    expect(waitedThreadState({ state: 'running', outcome: 'finished' })).toBe('finished')
    expect(waitedThreadState({ state: 'queued' })).toBe('waiting')
    expect(waitedThreadState({ state: 'delivered' })).toBe('finished')
  })
})

describe('waitedOnThread', () => {
  const working: ThreadLifecycle = { state: 'running' }
  const finished: ThreadLifecycle = { state: 'running', outcome: 'finished' }
  const of = (lifecycle: ThreadLifecycle, extra: { reported?: boolean; done?: boolean } = {}) =>
    waitedOnThread({ threadId: 'a', title: 'A', lifecycle, reported: false, done: false, ...extra })

  it('counts only threads queued, working, failed or needing the person', () => {
    expect(of(working)?.state).toBe('working')
    expect(of({ state: 'queued' })?.state).toBe('waiting')
    expect(of({ state: 'waiting', waiting: { on: 'person', why: 'approval' } })?.state).toBe('needs-you')
    expect(of({ state: 'running', outcome: 'failed' })?.state).toBe('failed')
  })

  it('never counts one that finished, delivered, stopped, was archived or done, or has reported', () => {
    expect(of(finished)).toBeNull()
    expect(of({ state: 'delivered' })).toBeNull()
    expect(of({ state: 'running', outcome: 'stopped' })).toBeNull()
    expect(of({ state: 'archived' })).toBeNull()
    expect(of(working, { done: true })).toBeNull()
    expect(of(working, { reported: true })).toBeNull()
    expect(of({ state: 'waiting', waiting: { on: 'person', why: 'goal-paused' } })).toBeNull()
  })

  it('leaves no “3 threads working” once every one of seven threads finished or delivered', () => {
    const lifecycles = [working, working, working, finished, finished, { state: 'delivered' as const }, finished]
    const read = (list: ThreadLifecycle[]) =>
      list.flatMap(
        (lifecycle, index) =>
          waitedOnThread({ threadId: `${index}`, title: `T${index}`, lifecycle, reported: false, done: false }) ?? [],
      )
    const line = (waitingOn: WaitedThread[]) => {
      const lifecycle = threadLifecycle({ status: 'idle', executionState: 'idle', waitingOn }, null)
      return waitedThreadsLine(lifecycle.waiting, waitingOn)
    }
    expect(line(read(lifecycles))).toMatchObject({ text: '{0} threads working', values: { 0: 3 } })
    const settled = read(lifecycles.map((lifecycle) => (lifecycle === working ? finished : lifecycle)))
    expect(settled).toEqual([])
    expect(line(settled)).toBeNull()
  })
})

describe('a done thread whose started threads still work', () => {
  const waitingOn = [thread('child', 'Weekday holidays')]
  const idle: LifecycleTask = { status: 'idle', executionState: 'idle', waitingOn }
  const pullRequest: NonNullable<LifecycleTask['pullRequest']> = {
    repoId: 'repo',
    number: 1,
    url: 'https://example.test/pr/1',
    title: 'Holidays',
    state: 'open',
    draft: false,
    stage: 'replies-ready',
  }

  it.each<[string, LifecycleTask, LifecycleFacts | null]>([
    ['marked done', { ...idle, doneAt: 1 }, null],
    ['delivered in a pull request', { ...idle, pullRequest }, null],
    ['landed by a push the host saw', idle, { delivered: { via: 'pushed' as const, branch: 'main' } }],
  ])('%s: it reads as settled, with no line', (_name, task, facts) => {
    const lifecycle = threadLifecycle(task, null, facts)
    expect(lifecycle.state).not.toBe('waiting')
    expect(waitedThreadsLine(lifecycle.waiting, waitingOn)).toBeNull()
  })

  it('still counts the child for a parent that is not done', () => {
    expect(threadLifecycle(idle, null).waiting).toMatchObject({ on: 'thread', threadId: 'child' })
  })
})
