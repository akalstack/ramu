import { describe, expect, it } from 'vitest'
import {
  groupNamed,
  groupsByHost,
  keepsGroups,
  projectGroups,
  renamedGroup,
  reorderedGroups,
  ungrouped,
} from '../src/chat/projectGroups'
import { chatsParts, type ConversationGroup } from '../src/chat/conversations'
import { autoOrder } from '../src/chat/threadFold'
import { threadMenu, threadMenuFacts } from '../src/chat/threadMenu'
import type { ProjectGroup } from '../src/types/workspace'

const group = (id: string, place: number, at = 1, name = id): ProjectGroup => ({ id, name, place, at })
const project = (id: string, host: string, inGroup?: ProjectGroup | null) => ({ id, host, group: inGroup })
const names = (list: ReturnType<typeof projectGroups<ReturnType<typeof project>>>) =>
  list.map((entry) => [entry.group.name, entry.projects.map((each) => each.id)])

describe('groups', () => {
  it('span hosts and keep their order', () => {
    const list = projectGroups([
      project('a', 'mac', group('home', 1)),
      project('b', 'studio', group('work', 0)),
      project('c', 'mac', group('work', 0)),
      project('d', 'old'),
      project('e', 'mac', null),
    ])
    expect(names(list)).toEqual([
      ['work', ['b', 'c']],
      ['home', ['a']],
    ])
  })

  it('take the newest name and place where a host that was away has older ones', () => {
    const list = projectGroups([
      project('a', 'mac', group('g', 3, 9, 'New name')),
      project('b', 'studio', group('g', 0, 2, 'Old name')),
      project('c', 'mac', group('h', 1)),
    ])
    expect(names(list)).toEqual([
      ['h', ['c']],
      ['New name', ['a', 'b']],
    ])
  })

  it('are made by a name, and one already there by that name is used', () => {
    const list = projectGroups([project('a', 'mac', group('work', 4, 1, 'Work'))])
    expect(groupNamed(list, '  My   trips ', { id: 'n', at: 7 })).toEqual({
      id: 'n',
      name: 'My trips',
      place: 5,
      at: 7,
    })
    expect(groupNamed(list, 'work', { id: 'n', at: 7 })?.id).toBe('work')
    expect(groupNamed(list, '   ', { id: 'n', at: 7 })).toBeNull()
    expect(groupNamed([], 'First', { id: 'n', at: 7 })?.place).toBe(0)
  })

  it('are renamed, moved and undone on every host they are on', () => {
    const list = projectGroups([
      project('a', 'mac', group('work', 0)),
      project('b', 'studio', group('work', 0)),
      project('c', 'mac', group('home', 1)),
    ])
    const told = (changes: ReturnType<typeof ungrouped<ReturnType<typeof project>>>) =>
      Object.fromEntries(
        groupsByHost(
          changes,
          (each) => each.host,
          (each) => each.id,
        ),
      )
    const renamed = group('work', 0, 5, 'Office')
    expect(told(renamedGroup(list[0]!, 'Office', 5))).toEqual({ mac: [['a', renamed]], studio: [['b', renamed]] })
    expect(renamedGroup(list[0]!, ' work ', 5)).toEqual([])
    expect(told(ungrouped(list[0]!))).toEqual({ mac: [['a', null]], studio: [['b', null]] })
    expect(told(reorderedGroups(list, 'home', 'work', 5))).toEqual({
      mac: [
        ['c', group('home', 0, 5)],
        ['a', group('work', 1, 5)],
      ],
      studio: [['b', group('work', 1, 5)]],
    })
  })
})

describe('the Projects list', () => {
  const chat = (id: string, lastActiveAt: number, extra: { group?: ProjectGroup | null; pinnedAt?: number } = {}) => ({
    id,
    lastActiveAt,
    createdAt: 0,
    pinnedAt: null,
    status: 'idle' as const,
    ...extra,
  })
  const list = (host: string, tasks: ReturnType<typeof chat>[]) =>
    ({
      key: `${host}:ramu-chat`,
      host,
      kind: 'in-app',
      channelId: 'ramu-chat',
      name: '',
      tasks,
      work: {},
    }) as unknown as ConversationGroup<ReturnType<typeof chat>>
  const ids = (rows: { task: { id: string } }[]) => rows.map((row) => row.task.id)

  it('lists grouped projects under their group, and a pinned one on top', () => {
    const work = group('work', 0)
    const parts = chatsParts([
      list('mac', [chat('free', 5), chat('one', 1, { group: work }), chat('pin', 1, { group: work, pinnedAt: 3 })]),
      list('studio', [chat('two', 9, { group: work })]),
    ])
    expect(ids(parts.own)).toEqual(['pin', 'free'])
    expect(parts.groups.map((part) => [part.group.id, ids(part.rows), part.count])).toEqual([
      ['work', ['two', 'one'], 2],
    ])
  })

  it('is as it was with no groups', () => {
    const parts = chatsParts([list('mac', [chat('a', 1), chat('b', 2)])])
    expect(ids(parts.own)).toEqual(['b', 'a'])
    expect(parts.groups).toEqual([])
  })

  it('keeps grouped projects when an own order starts', () => {
    const tasks = [chat('a', 3, { group: group('g', 0) }), chat('b', 2)]
    expect(autoOrder([list('mac', tasks)] as never, []).map((task) => (task as { id: string }).id)).toEqual(['b', 'a'])
  })
})

it('offers Move to group only for a project on a host that keeps groups', () => {
  const task = {
    projectId: 'no-project',
    status: 'idle',
    doneAt: null,
    pinnedAt: null,
    pullRequest: null,
    channel: { inApp: true },
  }
  const offers = (extra: object, viewOnly = false) =>
    threadMenu(threadMenuFacts({ ...task, ...extra } as never, { viewOnly }))
      .flat()
      .some((item) => item.action === 'group')
  expect(offers({ group: null })).toBe(true)
  expect(offers({ group: null }, true)).toBe(false)
  expect(offers({})).toBe(false)
  expect(offers({ group: null, channel: { inApp: false } })).toBe(false)
  expect([keepsGroups({}), keepsGroups({ group: null })]).toEqual([false, true])
})
