import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { TaskEnd } from '../src/sidebar/projects/TaskStateIcon'

vi.mock('../src/i18n', () => ({ t: (text: string) => text, useLanguage: () => 'en', formatLocale: () => 'en' }))

const task = (extra: Partial<Task> = {}) =>
  ({ id: 't', status: 'idle', lastActiveAt: Date.now(), pinnedAt: null, ...extra }) as Task
const end = (thread: Task, { unread = false, done = false } = {}) =>
  renderToStaticMarkup(createElement(TaskEnd, { task: thread, unread, done, children: (tail: ReactNode) => tail }))
const firstLine = (thread: Task, { unread = false, done = false } = {}) =>
  renderToStaticMarkup(
    createElement(TaskEnd, {
      task: thread,
      unread,
      done,
      children: (tail: ReactNode) => createElement('span', { className: 'first-line' }, 'title', tail, 'actions'),
    }),
  )
const stateOf = (html: string) => /data-(?:status|state)="([^"]+)"/.exec(html)?.[1]

it('colours a thread’s age by how it reads, and puts its state mark before the age on every row', () => {
  const html = firstLine(task({ status: 'running' }))
  expect(html).toMatch(
    /^<span class="first-line">title<span class="task-mark[^"]*">.*data-status="running".*<span class="task-trailing[^"]*">.*task-time[^"]*--run.*<\/span>actions<\/span>$/,
  )
  expect(html.match(/task-trailing/g)).toHaveLength(1)
  expect(html.match(/task-mark/g)).toHaveLength(1)
  expect(end(task({ status: 'failed' }))).toMatch(/task-time[^"]*text-bad/)
  const idle = firstLine(task())
  expect(idle).not.toContain('task-mark')
  expect(idle).toMatch(/task-time[^"]*text-muted-foreground/)
})

it('draws each state before the age with its own icon and name', () => {
  expect(stateOf(firstLine(task({ status: 'running' })))).toBe('running')
  expect(stateOf(firstLine(task({ status: 'failed' })))).toBe('failed')
  const asks = firstLine(task({ status: 'needs-input' }))
  expect(stateOf(asks)).toBe('needs-you')
  expect(asks).toMatch(/text-need/)
  const done = firstLine(task(), { done: true })
  expect(stateOf(done)).toBe('done')
  expect(done).toMatch(/aria-label="Done"/)
  expect(done).toMatch(/opacity-60/)
})

it('gives every done row the same check mark and age, however it ended and whether or not it was read', () => {
  const plain = firstLine(task(), { done: true })
  for (const extra of [
    { status: 'ready-for-review' },
    { status: 'failed' },
    { status: 'running', turnStartedAt: 1 },
    { status: 'idle', goalState: { status: 'paused' } },
    { status: 'idle', pullRequest: { state: 'open', stage: 'checks-failing', checks: 'failure' } },
    { status: 'idle', waitingOn: [{ threadId: 'o', title: 'Other', state: 'working' }] },
  ] as Partial<Task>[])
    for (const unread of [false, true]) expect(firstLine(task(extra), { done: true, unread })).toBe(plain)
  // A thread that only finished has no check mark: it is not under Done.
  expect(stateOf(firstLine(task({ status: 'ready-for-review' })))).toBeUndefined()
})

it('shows an open pull request while its checks run or fail, coloured by state', () => {
  const pr = (checks: 'pending' | 'failure' | 'success') =>
    task({ pullRequest: { state: 'open', stage: 'ready', checks, draft: false, number: 1 } as Task['pullRequest'] })
  const running = firstLine(pr('pending'))
  expect(stateOf(running)).toBe('checks-running')
  expect(running).toMatch(/aria-label="Checks running"/)
  expect(firstLine(pr('failure'))).toMatch(/text-bad[^>]*aria-label="Checks failed"/)
  expect(stateOf(firstLine(pr('success')))).toBeUndefined()
})

it('leaves unread to the title: a finished result not yet viewed draws no icon', () => {
  expect(stateOf(firstLine(task(), { unread: true }))).toBeUndefined()
})

it('draws a thread waiting its turn in the running colour, softened, and one that ended in grey', () => {
  const held = end(task({ hold: { kind: 'room', host: 'mac', why: 'memory', position: 1, since: 1 } }))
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
    const html = firstLine(task({ doneAt: 1, goalState: { status, objective: 'Ship' } }), { done: true })
    expect(stateOf(html)).toBe('done')
    expect(html).not.toContain('text-need')
  }
})

it('does not read a blocked goal as Needs you', () => {
  const html = firstLine(task({ goalState: { status: 'blocked', objective: 'Ship' } }))
  expect(stateOf(html)).not.toBe('needs-you')
})

it('says a thread waiting on threads at work with the working mark, never with a menu’s three dots', () => {
  const svg = (html: string) => html.slice(html.indexOf('<svg'), html.indexOf('</svg>'))
  const waits = firstLine(
    task({
      waitsOn: { threadId: 'a' },
      waitingOn: [{ threadId: 'a', title: 'Docs', state: 'working' }],
    } as Partial<Task>),
  )
  expect(stateOf(waits)).toBe('running')
  expect(svg(waits)).toBe(svg(firstLine(task({ status: 'running' }))))
  // Only its name tells the two apart.
  expect(waits).toMatch(/task-mark.*aria-label="Waiting on \{0\}"/)
})

it('ends every age at the same right edge, however short it is', () => {
  const slot = /<span class="(task-trailing[^"]*)">/.exec(firstLine(task()))![1]!
  expect(slot).toContain('justify-end')
  expect(slot).not.toContain('justify-center')
})
