import { describe, expect, it } from 'vitest'
import {
  askHosts,
  keepEdits,
  parseTidyUp,
  tidies,
  tidyChanges,
  tidyPlan,
  tidyUpPrompt,
  type TidyPlan,
} from '../src/chat/tidyUp'
import type { ProjectGroup } from '../src/types/workspace'

const work: ProjectGroup = { id: 'w', name: 'Work', place: 0, at: 1 }
const project = (id: string, group: ProjectGroup | null = null) => ({ id, group })
const projects = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]

describe('the model’s answer', () => {
  it('is read from around other text', () => {
    const text = 'Here you go:\n```json\n{"groups":[{"name":" Trips ","projects":[1,3]}],"archive":[2]}\n```'
    expect(parseTidyUp(text, projects)).toEqual({ groups: [{ name: 'Trips', projects: ['a', 'c'] }], archive: ['b'] })
  })

  it('keeps what holds up of a partly wrong one', () => {
    const text = JSON.stringify({
      groups: [
        { name: 'One', projects: [1, 1, 99, '2', null, 0] },
        { name: 'Two', projects: [1, 2] },
        { name: '', projects: [3] },
        { projects: [3] },
        { name: 'Empty', projects: [] },
        null,
      ],
      archive: 'none',
      extra: true,
    })
    expect(parseTidyUp(text, projects)).toEqual({
      groups: [
        { name: 'One', projects: ['a'] },
        { name: 'Two', projects: ['b'] },
      ],
      archive: [],
    })
  })

  it('is refused when it is no list of groups', () => {
    for (const text of ['', 'I cannot do that.', '{"groups":[', '{"groups":"x"}', '[]'])
      expect(parseTidyUp(text, projects)).toBeNull()
  })
})

it('tells the model names only, as data', () => {
  const prompt = tidyUpPrompt(
    [{ id: 'secret-id', title: 'Fix "login"', repositories: ['ramu'], group: 'Work' }],
    ['Work'],
  )
  expect(prompt).toContain('{"number":1,"name":"Fix \\"login\\"","repositories":["ramu"],"group":"Work"}')
  expect(prompt).not.toContain('secret-id')
})

describe('the preview', () => {
  const a = project('a')
  const b = project('b')
  const c = project('c')
  const mine = project('mine', work)
  const all = [a, b, c, mine]
  const shown = (plan: TidyPlan<{ id: string; group: ProjectGroup | null }>) =>
    plan.groups.map((group) => [
      group.name,
      group.own,
      plan.rows.filter((row) => row.to === group.key).map((row) => row.project.id),
    ])

  it('joins hosts’ groups of one name, adds to the person’s own, and drops a group of one', () => {
    const plan = tidyPlan(
      all,
      [
        {
          groups: [
            { name: 'Trips', projects: [a] },
            { name: 'Alone', projects: [c] },
          ],
          archive: [c],
        },
        { groups: [{ name: 'trips', projects: [b] }], archive: [] },
      ],
      false,
    )
    expect(shown(plan)).toEqual([
      ['Work', true, []],
      ['Trips', false, ['a', 'b']],
    ])
    expect(plan.archive).toEqual([{ project: c, on: false }])
    expect(shown(tidyPlan(all, [{ groups: [{ name: 'work', projects: [a] }], archive: [] }], false))).toEqual([
      ['Work', true, ['a']],
    ])
  })

  it('leaves the person’s groups alone unless they allow changing them', () => {
    const suggestion = [{ groups: [{ name: 'Trips', projects: [a, mine] }], archive: [] }]
    expect(shown(tidyPlan(all, suggestion, false))).toEqual([['Work', true, []]])
    expect(shown(tidyPlan(all, suggestion, true))).toEqual([
      ['Work', true, []],
      ['Trips', false, ['a', 'mine']],
    ])
  })

  it('writes only what is ticked, as the person left it', () => {
    const plan = tidyPlan(all, [{ groups: [{ name: 'Trips', projects: [a, b, c] }], archive: [] }], false)
    const at = { newId: () => 'new', at: 9 }
    const trips = { id: 'new', name: 'Travel', place: 1, at: 9 }
    const edited = {
      ...plan,
      groups: plan.groups.map((group) => (group.own ? group : { ...group, name: 'Travel' })),
      rows: plan.rows.map((row) =>
        row.project === b ? { ...row, on: false } : row.project === c ? { ...row, to: 'w' } : row,
      ),
    }
    expect(tidyChanges(edited, all, at)).toEqual([
      { project: a, group: trips },
      { project: c, group: work },
    ])
    expect(tidies(edited, all)).toBe(true)
    const off = { ...plan, rows: plan.rows.map((row) => ({ ...row, on: false })) }
    expect([tidies(off, all), tidyChanges(off, all, at)]).toEqual([false, []])
  })

  it('renames a group the person has, for those in it and those that join', () => {
    const plan = tidyPlan(all, [{ groups: [{ name: 'Work', projects: [a] }], archive: [] }], false)
    const office = { ...work, name: 'Office', at: 9 }
    const renamed = { ...plan, groups: [{ ...plan.groups[0]!, name: 'Office' }] }
    expect(tidyChanges(renamed, all, { newId: () => 'x', at: 9 })).toEqual([
      { project: a, group: office },
      { project: mine, group: office },
    ])
  })
})

it('keeps the names, ticks and places the person set when the preview is made again', () => {
  const [a, b, c, mine] = [project('a'), project('b'), project('c'), project('mine', work)]
  const suggested = [
    {
      groups: [
        { name: 'Trips', projects: [a, b, mine] },
        { name: 'work', projects: [c] },
      ],
      archive: [c],
    },
  ]
  const first = tidyPlan([a, b, c, mine], suggested, false)
  const edited = {
    groups: first.groups.map((group) => (group.own ? group : { ...group, name: 'Travel' })),
    rows: first.rows.map((row) =>
      row.project === a ? { ...row, on: false } : row.project === b ? { ...row, to: 'w' } : row,
    ),
    archive: [{ project: c, on: true }],
  }
  const again = keepEdits(tidyPlan([a, b, c, mine], suggested, true), edited)
  expect(again.groups.map((group) => group.name)).toEqual(['Work', 'Travel'])
  expect(again.rows.map((row) => [row.project.id, row.to, row.on])).toEqual([
    ['a', 'new:trips', false],
    ['b', 'w', true],
    ['mine', 'new:trips', true],
    ['c', 'w', true],
  ])
  expect(again.archive).toEqual([{ project: c, on: true }])
})

it('asks each host about its own projects, and one that fails leaves the others’ groups', async () => {
  const hosts = new Map([
    ['a', new Map([['one', 'A one']])],
    ['b', new Map([['one', 'B one']])],
  ])
  const { suggested, failed } = await askHosts(hosts, async (host) => {
    if (host === 'b') throw new Error('Usage limit')
    return { groups: [{ name: 'Trips', projects: ['one', 'gone'] }], archive: ['one'] }
  })
  expect(suggested).toEqual([{ groups: [{ name: 'Trips', projects: ['A one'] }], archive: ['A one'] }])
  expect([...failed]).toEqual([['b', new Error('Usage limit')]])
})
