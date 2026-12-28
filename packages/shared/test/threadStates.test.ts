import { expect, it } from 'vitest'
import { IN_APP_CHAT_ID } from '../src/chat/conversations'
import { threadLifecycle } from '../src/chat/threadLifecycle'
import { threadStatus } from '../src/chat/threadStatus'
import {
  finishedStateKeys,
  threadStates,
  threadStateWords,
  withSeenStates,
  type ThreadStateFacts,
} from '../src/chat/threadStates'
import type { NeedsYouReason } from '../src/needsYouReasons'
import { NO_PROJECT } from '../src/types/workspace'
import type { ChatGoal, PullRequestCreation, Task, TaskPullRequest } from '../src/types'

const say = (text: string, values: Record<string, unknown> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]))
const task = (extra: Partial<Task> = {}) =>
  ({ id: 't', title: 'T', status: 'idle', createdAt: 1, lastActiveAt: 1, ...extra }) as Task
const pr = (extra: Partial<TaskPullRequest> = {}) =>
  ({
    repoId: 'r',
    number: 7,
    title: 'Fix the total',
    url: 'https://example.com/pull/7',
    state: 'open',
    draft: false,
    stage: 'checks-pending',
    ...extra,
  }) as TaskPullRequest
const goal = (extra: Partial<ChatGoal> = {}) =>
  ({ id: 'g', objective: 'Ship it', status: 'paused', reason: '', ...extra }) as ChatGoal
const creation = (extra: Partial<PullRequestCreation> = {}) =>
  ({
    id: 'c',
    taskId: 't',
    repoId: 'r',
    state: 'running',
    step: 'publishing',
    startedAt: 10,
    input: { title: 'Fix' },
    ...extra,
  }) as PullRequestCreation
const approval: NeedsYouReason = {
  kind: 'request',
  blocker: { kind: 'approval', count: 1 },
  request: { requestId: 'q', sessionId: 's', kind: 'approval' } as never,
  sessionId: 's',
}
const failure: NeedsYouReason = { kind: 'failure', sessionId: 's', error: 'Out of credit' }
const kinds = (facts: Partial<ThreadStateFacts>, seen?: (key: string) => boolean) =>
  threadStates({ task: task(), goal: null, ...facts }, seen).map((state) => state.kind)
const words = (facts: Partial<ThreadStateFacts>) =>
  threadStates({ task: task(), goal: null, ...facts }).map((state) => threadStateWords(state, say))

it('puts what needs the person first, then what failed, what is ready, what goes on and what is over', () => {
  const all = threadStates({
    task: task({
      pullRequest: pr({ stage: 'ready' }),
      waitsOn: { threadId: 'other', title: 'Import' },
    }),
    goal: goal(),
    reasons: [failure, approval],
    pausedQueue: { count: 2, stopped: true },
  })
  expect(all.map(({ kind, tier }) => [kind, tier])).toEqual([
    ['reason', 'person'],
    ['reason', 'failed'],
    ['queue-paused', 'failed'],
    ['goal', 'failed'],
    ['pull-request', 'ready'],
    ['after-thread', 'progress'],
  ])
  expect(new Set(all.map((state) => state.key)).size).toBe(all.length)
  // Finished comes after everything else.
  expect(kinds({ task: task({ pullRequest: pr({ state: 'merged' }), waitsOn: { threadId: 'x' } }) })).toEqual([
    'after-thread',
    'pull-request',
  ])
  expect(kinds({})).toEqual([])
})

it('places a pull request by what it waits on', () => {
  const tier = (extra: Partial<TaskPullRequest>) =>
    threadStates({ task: task({ pullRequest: pr(extra) }), goal: null })[0]!.tier
  expect(tier({ stage: 'checks-failing' })).toBe('failed')
  expect(tier({ stage: 'conflicts', merging: 'queued' })).toBe('failed')
  expect(tier({ stage: 'ready', merging: 'refused' })).toBe('failed')
  expect(tier({ stage: 'ready' })).toBe('ready')
  expect(tier({ stage: 'checks-failing', merging: 'auto', onHold: { reason: 'checks' } })).toBe('failed')
  const worker = { taskId: 'w', title: 'Fix' }
  expect(tier({ stage: 'checks-failing', merging: 'auto', onHold: { reason: 'checks', worker } })).toBe('progress')
  expect(tier({ stage: 'ready', merging: 'auto' })).toBe('progress')
  expect(tier({ stage: 'checks-pending' })).toBe('progress')
  expect(tier({ state: 'merged' })).toBe('finished')
})

it('says a merge that is queued, waiting for its checks or given up on', () => {
  const title = (extra: Partial<TaskPullRequest>) => words({ task: task({ pullRequest: pr(extra) }) })[0]!.title
  expect(title({ merging: 'queued' })).toBe('#7 · In the merge queue')
  expect(title({ merging: 'auto' })).toBe('#7 · Auto-merge on')
  expect(title({ stage: 'ready', merging: 'refused' })).toBe('#7 · Not merged')
  const held = task({
    pullRequest: pr({ merging: 'auto', onHold: { reason: 'checks', worker: { taskId: 'w', title: 'Login' } } }),
  })
  expect(words({ task: held })[0]).toMatchObject({
    title: '#7 · Merge on hold',
    detail: expect.stringMatching(/^Checks failed · Login is fixing it · /),
  })
  // What stops the merge is said before that one was asked for.
  expect(title({ stage: 'conflicts', merging: 'auto' })).not.toContain('Auto-merge')
})

it('says who is resolving its conflicts, this thread or another', () => {
  const detail = (taskId: string) =>
    words({ task: task({ pullRequest: pr({ stage: 'conflicts', resolving: { taskId, title: 'Lists' } }) }) })[0]!.detail
  expect(detail(task().id)).toMatch(/^Resolving conflicts · /)
  expect(detail('other')).toMatch(/^Resolving in Lists · /)
})

it('says one thing once', () => {
  const own = pr({ stage: 'replies-ready' })
  const review: NeedsYouReason = { kind: 'pull-request', sessionId: 's', pullRequest: own }
  expect(kinds({ task: task({ pullRequest: own }), reasons: [review] })).toEqual(['reason'])
  // Once the thread is linked to what was created, its pull request says the rest.
  const done = creation({ state: 'done', number: 7, url: own.url })
  expect(kinds({ creation: done })).toEqual(['creation'])
  expect(kinds({ task: task({ pullRequest: own }), creation: done })).toEqual(['pull-request'])
  // Several pull requests of one thread are one row, counted.
  expect(words({ task: task({ pullRequest: pr({ otherCount: 2 }) }) })).toEqual([
    { title: expect.stringContaining('#7'), detail: expect.stringContaining('3 pull requests') },
  ])
  // The limit's row stands for the goal it holds.
  expect(kinds({ goal: goal({ pausedBy: 'provider-limit' as never }), atLimit: true })).toEqual(['limit'])
})

it('lets go only of what is finished, once it was seen', () => {
  const merged = task({ pullRequest: pr({ state: 'merged' }), doneAt: 5 })
  const states = threadStates({ task: merged, goal: null })
  expect(states.map((state) => state.kind)).toEqual(['pull-request', 'done'])
  const keys = finishedStateKeys(states)
  expect(keys).toHaveLength(2)
  expect(kinds({ task: merged }, (key) => keys.includes(key))).toEqual([])
  // Done again later is news again.
  expect(kinds({ task: { ...merged, doneAt: 6 } }, (key) => keys.includes(key))).toEqual(['done'])
  // Done with messages still held goes on saying so.
  expect(finishedStateKeys(threadStates({ task: task({ doneAt: 5 }), goal: null, queued: 1 }))).toEqual([])
  const standing = threadStates({
    task: task({ pullRequest: pr({ stage: 'checks-failing' }), waitsOn: { threadId: 'x' } }),
    goal: goal(),
    reasons: [approval, failure],
    creation: creation({ state: 'failed', error: 'No access' }),
    atLimit: true,
    threadsAtLimit: true,
    pausedQueue: { count: 1, stopped: false },
  })
  expect(standing.length).toBeGreaterThan(6)
  expect(finishedStateKeys(standing)).toEqual([])
})

it('offers a device that may only look nothing it could not do, and a helper nothing of its thread', () => {
  const facts = { task: task({ doneAt: 5 }), creation: creation({ state: 'failed', error: 'x' }) }
  expect(kinds({ ...facts, readOnly: true })).toEqual([])
  const busy = task({ pullRequest: pr(), waitsOn: { threadId: 'x' } })
  expect(kinds({ task: busy, helper: true, atLimit: true, pausedQueue: { count: 1, stopped: false } })).toEqual([
    'limit',
    'queue-paused',
  ])
  expect(kinds({ task: task({ status: 'archived', pullRequest: pr() }) })).toEqual([])
})

it('leaves a goal that asks nothing of the person out', () => {
  expect(kinds({ goal: goal({ status: 'active' }) })).toEqual([])
  expect(kinds({ goal: goal({ status: 'blocked' }) })).toEqual(['goal'])
  expect(kinds({ goal: goal({ status: 'blocked' }), goalWaitsOnThreads: true })).toEqual([])
  expect(kinds({ goal: goal({ status: 'blocked' }), busy: true })).toEqual([])
  expect(kinds({ goal: goal(), task: task({ doneAt: 3 }) })).toEqual(['done'])
})

it('keeps the newest seen states, each once', () => {
  expect(withSeenStates(['a', 'b'], ['a'])).toEqual(['b', 'a'])
  expect(withSeenStates(['a', 'b', 'c'], ['d'], 3)).toEqual(['b', 'c', 'd'])
})

it('says a pause first, and that Resume is on the chat', () => {
  expect(words({ task: task({ paused: true }), reasons: [failure] })[0]).toEqual({
    title: 'Paused',
    detail: 'Writing here still runs this thread',
  })
  const chat = task({ paused: true, projectId: NO_PROJECT, channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true } })
  expect(words({ task: chat })).toEqual([{ title: 'Paused', detail: 'Reports wait until you resume' }])
  expect(kinds({ task: task({ paused: false }) })).toEqual([])
  expect(threadLifecycle(chat).waiting).toEqual({ on: 'paused' })
  expect(threadStatus({ ...chat, status: 'running' }, false)?.short).toBe('Working')
  expect(threadStatus(chat, false)?.short).toBe('Paused')
})

it('shows a waiting goal quietly by what it waits for, after the pull request that says the same', () => {
  const waiting = goal({ status: 'active', updatedAt: 1, reason: 'The deploy runs', waiting: { on: 'command' } })
  const [state] = threadStates({ task: task(), goal: waiting })
  expect(state).toMatchObject({ kind: 'goal', tier: 'progress' })
  expect(threadStateWords(state!, say)).toEqual({ title: 'Goal · Waiting for a command', detail: 'The deploy runs' })
  expect(threadStates({ task: task(), goal: waiting, busy: true })).toEqual([])
  const onChecks = goal({ status: 'active', waiting: { on: 'checks' } })
  const own = threadStates({ task: task({ pullRequest: pr({ checks: 'pending' }) }), goal: onChecks })
  expect(own.map((each) => each.kind)).toEqual(['pull-request'])
})
