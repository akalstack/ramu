import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { TaskEnd } from '../src/sidebar/projects/TaskStateIcon'

vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en' }))

const task = (extra: Partial<Task> = {}) =>
  ({ id: 't', status: 'idle', lastActiveAt: Date.now(), pinnedAt: null, ...extra }) as Task
const end = (thread: Task, { unread = false, done = false } = {}) =>
  renderToStaticMarkup(createElement(TaskEnd, { task: thread, unread, done }, 'actions'))

it('puts a working thread’s mark before its actions and age, and colours the age with it', () => {
  const html = end(task({ status: 'running' }))
  // On hover the actions take the age's place, so the mark before them stays.
  expect(html).toMatch(/task-mark.*task-state.*actions.*task-trailing.*task-time[^"]*--accent/)
  expect(end(task({ status: 'failed' }))).toMatch(/task-time[^"]*text-bad/)
})

it('leaves a quiet thread its age alone and checks a done one', () => {
  expect(end(task())).not.toContain('task-mark')
  expect(end(task())).toMatch(/task-time[^"]*text-muted-foreground/)
  expect(end(task(), { done: true })).toContain('aria-label="Done"')
})

it('gives each dot one colour, so no other can win over it', () => {
  const dot = (extra: Partial<Task>) => /task-state[^"]*?mr-1 ([^"]*)"/.exec(end(task(extra)))?.[1]
  expect(dot({ status: 'failed' })).toBe('dot bad')
  expect(dot({ status: 'needs-input' })).toBe('dot warn text-warn')
  expect(end(task({ status: 'failed' }))).not.toContain('.dot::before]:[background')
})

it('shows what is new on a done thread instead of its check', () => {
  const html = end(task(), { unread: true, done: true })
  expect(html).toContain('task-state')
  expect(html).not.toContain('aria-label="Done"')
})

it('gives a goal the target and ordinary work the dot, in the same place and colour', () => {
  const goal = (status: string) => ({ goalState: { status, objective: 'Ship' } }) as Partial<Task>
  const shape = (html: string) => (html.includes('lucide-target') ? 'target' : html.includes(' dot') ? 'dot' : 'none')
  for (const [extra, tone] of [
    [{ status: 'running' }, '--accent'],
    [{ status: 'needs-input' }, 'text-warn'],
    [{ status: 'failed' }, 'text-bad'],
  ] as const) {
    expect(shape(end(task(extra)))).toBe('dot')
    const html = end(task({ ...extra, ...goal('active') }))
    expect([extra.status, shape(html)]).toEqual([extra.status, 'target'])
    expect(html).toContain('task-mark')
    expect(html).toContain(tone)
  }
  expect(shape(end(task(goal('paused'))))).toBe('target')
  // Its goal is over, so a finished thread that was not opened yet has the still dot.
  expect(shape(end(task(goal('completed')), { unread: true }))).toBe('dot')
})

it('says how long a working turn has run instead of a "now" that never moves, and a quiet thread its age', () => {
  const started = Date.now() - 4 * 60_000 - 5_000
  expect(end(task({ status: 'running', turnStartedAt: started }))).toMatch(/task-time[^>]*>4m</)
  expect(end(task({ status: 'running', turnStartedAt: Date.now() }))).toMatch(/task-time[^>]*>&lt;1m</)
  expect(end(task({ lastActiveAt: Date.now() - 2 * 3600_000 }))).toMatch(/task-time[^>]*>\{count\}h</)
})
