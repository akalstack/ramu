import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { TaskEnd } from '../src/sidebar/projects/TaskStateIcon'

vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en' }))

const task = (extra: Partial<Task> = {}) =>
  ({ id: 't', status: 'idle', lastActiveAt: Date.now(), pinnedAt: null, ...extra }) as Task
const end = (thread: Task, { unread = false, done = false } = {}) =>
  renderToStaticMarkup(createElement(TaskEnd, { task: thread, unread, done }, 'actions'))

it('puts a working thread’s glyph before its actions and age, and colours the age with it', () => {
  const html = end(task({ status: 'running' }))
  // On hover the actions take the age's place, so the glyph before them stays.
  expect(html).toMatch(/task-mark.*data-status="running".*actions.*task-trailing.*task-time[^"]*--run/)
  expect(end(task({ status: 'failed' }))).toMatch(/task-time[^"]*text-bad/)
})

it('leaves a quiet thread its age alone and checks a done one', () => {
  expect(end(task())).not.toContain('task-mark')
  expect(end(task())).toMatch(/task-time[^"]*text-muted-foreground/)
  expect(end(task(), { done: true })).toMatch(/data-status="done"[^>]*aria-label="Done"/)
})

it('draws each state with its own glyph', () => {
  const glyph = (extra: Partial<Task>) => /data-status="([^"]+)"/.exec(end(task(extra)))?.[1]
  expect(glyph({ status: 'failed' })).toBe('failed')
  expect(glyph({ status: 'needs-input' })).toBe('needs-you')
  expect(glyph({ status: 'running' })).toBe('running')
})

it('leaves the check off a thread with something new, whose row carries a heavier title', () => {
  expect(end(task(), { unread: true, done: true })).not.toContain('data-status')
  expect(end(task(), { unread: true })).not.toContain('data-status')
  // Marked done with nothing unread: the check.
  expect(end(task(), { done: true })).toContain('data-status="done"')
})

it('draws a thread waiting its turn in the running colour, softened, and one that ended in grey', () => {
  const held = end(task({ hold: { kind: 'room', host: 'mac', why: 'agents', position: 1, running: 2, limit: 2 } }))
  expect(held).toMatch(/task-time[^"]*text-\(--run\) opacity-70[^>]*>Waiting · \{2\}</)
  const stopped = end(task({ executionState: 'stopped' }))
  expect(stopped).toMatch(/task-time[^"]*text-muted-foreground/)
  expect(stopped).not.toContain('--run')
})

it('gives a thread working toward a goal the same glyph and colour as other work', () => {
  const goal = { goalState: { status: 'active', objective: 'Ship' } } as Partial<Task>
  for (const [extra, status, tone] of [
    [{ status: 'running' }, 'running', '--run'],
    [{ status: 'needs-input' }, 'needs-you', 'text-need'],
    [{ status: 'failed' }, 'failed', 'text-bad'],
  ] as const) {
    const html = end(task({ ...extra, ...goal }))
    expect(html).toContain(`data-status="${status}"`)
    expect(html).toContain(tone)
  }
})

it('says how long a working turn has run instead of a "now" that never moves, and a quiet thread its age', () => {
  const started = Date.now() - 4 * 60_000 - 5_000
  expect(end(task({ status: 'running', turnStartedAt: started }))).toMatch(/task-time[^>]*>4m</)
  expect(end(task({ status: 'running', turnStartedAt: Date.now() }))).toMatch(/task-time[^>]*>&lt;1m</)
  expect(end(task({ lastActiveAt: Date.now() - 2 * 3600_000 }))).toMatch(/task-time[^>]*>\{count\}h</)
})

it('shows a done thread checked, with no goal mark or Needs-you dot, even when its host still reports the goal', () => {
  for (const status of ['paused', 'blocked', 'turn-limit', 'active'] as const) {
    const html = end(task({ doneAt: 1, goalState: { status, objective: 'Ship' } }), { done: true })
    expect(html).toContain('data-status="done"')
    expect(html).not.toContain('needs-you')
    expect(html).not.toContain('text-need')
  }
})

const firstLine = (thread: Task, { unread = false, done = false } = {}) =>
  renderToStaticMarkup(
    createElement(TaskEnd, {
      task: thread,
      unread,
      done,
      children: (end: ReactNode) => createElement('span', { className: 'first-line' }, 'title', end, 'actions'),
    }),
  )

it('hands a row its glyph and age together, so its first line ends in them after the title', () => {
  const html = firstLine(task({ status: 'running' }))
  // Nothing leads the title; the glyph sits right before the age, and the actions that replace the age come after.
  expect(html).toMatch(
    /^<span class="first-line">title<span class="task-mark[^"]*">.*data-status="running".*<span class="task-trailing.*<\/span>actions<\/span>$/,
  )
  expect(html.match(/task-trailing/g)).toHaveLength(1)
  expect(html.match(/task-mark/g)).toHaveLength(1)
})

it('ends each state’s first line with its own glyph before the age, and an idle thread with the age alone', () => {
  const glyph = (thread: Task, flags?: { unread?: boolean; done?: boolean }) =>
    /title<span class="task-mark[^"]*">.*?data-status="([^"]+)".*task-trailing/.exec(firstLine(thread, flags))?.[1]
  expect(glyph(task({ status: 'needs-input' }))).toBe('needs-you')
  expect(glyph(task({ status: 'failed' }))).toBe('failed')
  expect(glyph(task({ status: 'running' }))).toBe('running')
  expect(glyph(task(), { done: true })).toBe('done')
  expect(glyph(task(), { unread: true })).toBeUndefined()
  const idle = firstLine(task())
  expect(idle).not.toContain('task-mark')
  expect(idle).not.toContain('data-status')
  expect(idle).toMatch(/^<span class="first-line">title<span class="task-trailing.*task-time[^"]*text-muted-foreground/)
})
