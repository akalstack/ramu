import { expect, it } from 'vitest'
import { withDayHeadings } from '../src/work/dayHeadings'
import type { ThreadListRow } from '../src/sidebar/projects/ThreadList'

const thread = (taskId: string): ThreadListRow => ({ key: taskId, taskId, render: () => taskId })
const days: Record<string, string> = { a: 'Today', b: 'Today', c: 'Yesterday', d: 'Dec 1' }

it('puts a heading above the first thread of each day on the page', () => {
  const rows = withDayHeadings([thread('a'), thread('b'), thread('c'), thread('d')], (id) => days[id] ?? '', String)
  expect(rows.map((row) => ('heading' in row ? `# ${String(row.render())}` : row.key))).toEqual([
    '# Today',
    'a',
    'b',
    '# Yesterday',
    'c',
    '# Dec 1',
    'd',
  ])
})

it('starts a later page with its own day heading', () => {
  const rows = withDayHeadings([thread('c')], (id) => days[id] ?? '', String)
  expect(rows.map((row) => row.key)).toEqual(['day:Yesterday', 'c'])
})
