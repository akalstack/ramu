import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { TaskAge, TaskGutterMark } from '../src/sidebar/projects/TaskStateIcon'

vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en' }))

const task = (extra: Partial<Task> = {}) =>
  ({ id: 't', status: 'idle', lastActiveAt: Date.now(), pinnedAt: null, ...extra }) as Task
const gutter = (thread: Task, { unread = false, done = false } = {}) =>
  renderToStaticMarkup(createElement(TaskGutterMark, { task: thread, unread, done }))

it('marks a working thread in the leading column and keeps its age at the right', () => {
  const working = task({ status: 'running' })
  expect(gutter(working)).toContain('task-gutter')
  expect(gutter(working)).toContain('task-state')
  const age = renderToStaticMarkup(createElement(TaskAge, { task: working }))
  expect(age).toContain('task-time')
  expect(age).not.toContain('task-state')
})

it('leaves the column empty for a quiet thread and checks a done one', () => {
  expect(gutter(task())).toBe('')
  expect(gutter(task(), { done: true })).toContain('aria-label="Done"')
})

it('shows what is new on a done thread instead of its check', () => {
  const html = gutter(task(), { unread: true, done: true })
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
    expect(shape(gutter(task(extra)))).toBe('dot')
    const html = gutter(task({ ...extra, ...goal('active') }))
    expect([extra.status, shape(html)]).toEqual([extra.status, 'target'])
    expect(html).toContain('task-gutter')
    expect(html).toContain(tone)
  }
  expect(shape(gutter(task(goal('paused'))))).toBe('target')
  // Its goal is over, so a finished thread that was not opened yet has the still dot.
  expect(shape(gutter(task(goal('completed')), { unread: true }))).toBe('dot')
})
