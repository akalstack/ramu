import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { RowStateSlot, TaskEnd } from '../src/sidebar/projects/TaskStateIcon'

vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en' }))

const task = (extra: Partial<Task> = {}) =>
  ({ id: 't', status: 'idle', lastActiveAt: Date.now(), pinnedAt: null, ...extra }) as Task
const end = (thread: Task, { unread = false, done = false } = {}) =>
  renderToStaticMarkup(createElement(TaskEnd, { task: thread, unread, done }, 'actions'))

const lead = (thread: Task, { unread = false, done = false, narrow = false } = {}) =>
  renderToStaticMarkup(createElement(RowStateSlot, { task: thread, unread, done, narrow }))
const stateOf = (html: string) => /data-(?:status|state)="([^"]+)"/.exec(html)?.[1]

it('colours a thread’s age by how it reads, and a quiet one in grey, without drawing a mark of its own', () => {
  const html = end(task({ status: 'running' }))
  expect(html).toMatch(/task-trailing.*task-time[^"]*--run/)
  expect(html).not.toContain('task-mark')
  expect(end(task({ status: 'failed' }))).toMatch(/task-time[^"]*text-bad/)
  expect(end(task())).toMatch(/task-time[^"]*text-muted-foreground/)
})

it('keeps the leading slot’s width for every state, so titles line up', () => {
  for (const thread of [task(), task({ status: 'running' }), task({ status: 'failed' })])
    expect(lead(thread)).toMatch(/^<span class="task-lead[^"]* w-5"/)
  expect(lead(task(), { narrow: true })).toMatch(/w-3\.5"/)
  expect(lead(task())).not.toContain('<svg')
})

it('draws each state in the leading slot with its own icon and name', () => {
  expect(stateOf(lead(task({ status: 'running' })))).toBe('running')
  expect(stateOf(lead(task({ status: 'failed' })))).toBe('failed')
  const asks = lead(task({ status: 'needs-input' }))
  expect(stateOf(asks)).toBe('needs-you')
  expect(asks).toMatch(/text-need/)
  const done = lead(task(), { done: true })
  expect(stateOf(done)).toBe('done')
  expect(done).toMatch(/aria-label="Done"/)
  expect(done).toMatch(/opacity-60/)
})

it('shows an open pull request while its checks run or fail, coloured by state', () => {
  const pr = (checks: 'pending' | 'failure' | 'success') =>
    task({ pullRequest: { state: 'open', stage: 'ready', checks, draft: false, number: 1 } as Task['pullRequest'] })
  const running = lead(pr('pending'))
  expect(stateOf(running)).toBe('checks-running')
  expect(running).toMatch(/aria-label="Checks running"/)
  expect(lead(pr('failure'))).toMatch(/text-bad[^>]*aria-label="Checks failed"/)
  expect(stateOf(lead(pr('success')))).toBeUndefined()
})

it('leaves unread to the title: a finished result not yet viewed draws no icon', () => {
  expect(stateOf(lead(task(), { unread: true }))).toBeUndefined()
})

it('draws a thread waiting its turn in the running colour, softened, and one that ended in grey', () => {
  const held = end(task({ hold: { kind: 'room', host: 'mac', why: 'agents', position: 1, running: 2, limit: 2 } }))
  expect(held).toMatch(/task-time[^"]*text-\(--run\) opacity-70[^>]*>Waiting · \{2\}</)
  const stopped = end(task({ executionState: 'stopped' }))
  expect(stopped).toMatch(/task-time[^"]*text-muted-foreground/)
  expect(stopped).not.toContain('--run')
})

it('says how long a working turn has run instead of a "now" that never moves, and a quiet thread its age', () => {
  const started = Date.now() - 4 * 60_000 - 5_000
  expect(end(task({ status: 'running', turnStartedAt: started }))).toMatch(/task-time[^>]*>4m</)
  expect(end(task({ status: 'running', turnStartedAt: Date.now() }))).toMatch(/task-time[^>]*>&lt;1m</)
  expect(end(task({ lastActiveAt: Date.now() - 2 * 3600_000 }))).toMatch(/task-time[^>]*>\{count\}h</)
})

it('shows a done thread checked, with no Needs-you icon, even when its host still reports the goal', () => {
  for (const status of ['paused', 'blocked', 'turn-limit', 'active'] as const) {
    const html = lead(task({ doneAt: 1, goalState: { status, objective: 'Ship' } }), { done: true })
    expect(stateOf(html)).toBe('done')
    expect(html).not.toContain('text-need')
  }
})

it('does not read a blocked goal as Needs you', () => {
  const html = lead(task({ goalState: { status: 'blocked', objective: 'Ship' } }))
  expect(stateOf(html)).not.toBe('needs-you')
})

it('lets a chat’s row, which has no leading slot, end its first line with its state before the age', () => {
  const html = renderToStaticMarkup(
    createElement(TaskEnd, {
      task: task({ status: 'running' }),
      unread: false,
      done: false,
      chatRow: true,
      children: (end: ReactNode) => createElement('span', { className: 'first-line' }, 'title', end, 'actions'),
    }),
  )
  expect(html).toMatch(
    /^<span class="first-line">title<span class="task-mark[^"]*">.*data-status="running".*task-trailing/,
  )
})
