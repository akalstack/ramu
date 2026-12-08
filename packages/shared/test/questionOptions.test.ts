import { expect, it } from 'vitest'
import { questionOptionRows } from '../src/questionOptions'

const options = [
  { label: 'A', description: '' },
  { label: 'B', description: '', group: 'One' },
  { label: 'C', description: '', group: 'One' },
  { label: 'D', description: '', group: 'Two', more: true },
  { label: 'E', description: '', group: 'Two', more: true },
]

it('heads each group once and folds the options kept for later', () => {
  const { rows, hidden } = questionOptionRows(options, { expanded: false, picked: new Set() })
  expect(rows.map((row) => [row.option.label, row.index, row.heading ?? null])).toEqual([
    ['A', 0, null],
    ['B', 1, 'One'],
    ['C', 2, null],
  ])
  expect(hidden).toBe(2)
})

it('shows the folded options when opened or when one of them is picked, keeping each one’s place', () => {
  for (const view of [
    { expanded: true, picked: new Set<string>() },
    { expanded: false, picked: new Set(['E']) },
  ]) {
    const { rows, hidden } = questionOptionRows(options, view)
    expect(hidden).toBe(0)
    expect(rows.at(-2)).toMatchObject({ option: { label: 'D' }, index: 3, heading: 'Two' })
    expect(rows.at(-1)).toMatchObject({ index: 4 })
  }
})
