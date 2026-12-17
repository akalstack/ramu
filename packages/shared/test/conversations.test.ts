import { describe, expect, it } from 'vitest'
import {
  IN_APP_CHAT_ID,
  chatAppFoldKey,
  chatAppsToOpen,
  chatHostBlock,
  chatHostOf,
  chatsAttention,
  chatsLayout,
  chatsParts,
  chatsSection,
  groupRows,
  isConversation,
  isInAppChat,
  needingIn,
  newlyNeeding,
  withTheirChats,
} from '../src/chat/conversations'
import { isQuietReply } from '../src/chat/quietReply'
import { NO_PROJECT, type Task } from '../src/types/workspace'

type Listed = Pick<Task, 'id' | 'projectId' | 'channel' | 'reportsTo' | 'startedFrom' | 'startedElsewhere'> & {
  host: string
}

const thread = (id: string, own: Partial<Listed> = {}): Listed => ({ id, projectId: 'p', host: 'a', ...own })
const chat = (id: string, own: Partial<Listed> = {}) =>
  thread(id, { projectId: NO_PROJECT, channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true }, ...own })
const telegram = (id: string, own: Partial<Listed> = {}) =>
  thread(id, { projectId: NO_PROJECT, channel: { id: 'tg', name: 'Telegram' }, ...own })
const ids = (tasks: readonly { id: string }[]) => tasks.map((task) => task.id)

describe('chatsSection', () => {
  it('tells chats from host data, never from a title', () => {
    expect(isInAppChat(chat('c'))).toBe(true)
    expect(isInAppChat(telegram('t'))).toBe(false)
    expect(isConversation(telegram('t'))).toBe(true)
    expect(isConversation(thread('Chat'))).toBe(false)
    // A chat app's thread in a project is a thread it started, not the conversation itself.
    expect(isConversation({ projectId: 'p', channel: { id: 'tg', name: 'Telegram' } })).toBe(false)
  })

  it('leads with each host’s chats in the app, then each chat app, and lists the rest below once', () => {
    const { groups, rest } = chatsSection(
      [thread('work'), telegram('dm'), chat('plan'), chat('other', { host: 'b' }), chat('ideas')],
      (task) => task.host,
    )
    expect(groups.map((group) => [group.key, group.kind, ids(group.tasks)])).toEqual([
      ['a:ramu-chat', 'in-app', ['plan', 'ideas']],
      ['b:ramu-chat', 'in-app', ['other']],
      ['a:tg', 'chat-app', ['dm']],
    ])
    expect(ids(rest)).toEqual(['work'])
  })

  it('lists a thread reporting to a chat on its host under that chat, and every other thread below', () => {
    const { groups, rest } = chatsSection(
      [
        chat('plan'),
        thread('fix', { reportsTo: 'plan' }),
        thread('review', { reportsTo: 'fix' }),
        thread('remote', { reportsTo: 'plan', host: 'b' }),
        telegram('dm'),
        thread('asked', { reportsTo: 'dm' }),
      ],
      (task) => task.host,
    )
    expect(groupRows(groups[0]!).map((row) => [row.task.id, row.depth])).toEqual([
      ['plan', 0],
      ['fix', 1],
    ])
    expect(groupRows(groups[1]!).map((row) => [row.task.id, row.depth])).toEqual([
      ['dm', 0],
      ['asked', 1],
    ])
    expect(ids(rest)).toEqual(['review', 'remote'])
  })
})

describe('the threads a chat’s threads started', () => {
  const by = (taskId: string) => ({ startedFrom: { groupId: 'g', taskId, title: null }, reportsTo: taskId })
  const tasks = [
    thread('helper-of-helper', by('helper')),
    thread('helper', by('fix')),
    chat('plan'),
    thread('fix', { reportsTo: 'plan' }),
    thread('lead'),
    thread('own', by('lead')),
  ]

  it('list under the same chat, however deep, and other threads’ stay below', () => {
    const { groups, rest } = chatsSection(tasks, (task) => task.host)
    expect(ids(groups[0]!.work.plan!)).toEqual(['helper-of-helper', 'helper', 'fix'])
    expect(ids(rest)).toEqual(['lead', 'own'])
  })

  it('bring the chat and the threads between into a narrowed list, so they stay under it', () => {
    expect(ids(withTheirChats(tasks, (task) => task.id === 'helper-of-helper'))).toEqual([
      'helper-of-helper',
      'helper',
      'plan',
      'fix',
    ])
  })
})

describe('threads a chat started once reportsTo has lapsed', () => {
  // The host drops `reportsTo` when the chat stopped or the app restarted; the start link stays.
  const from = (taskId: string) => ({ startedFrom: { groupId: 'g', taskId, title: null } })
  const tasks = [
    chat('plan'),
    thread('running', { ...from('plan'), reportsTo: 'plan' }),
    thread('lapsed', from('plan')),
    thread('lapsed-child', from('lapsed')),
    thread('other-project', { ...from('plan'), projectId: 'q' }),
    thread('own'),
    thread('detached', { startedFrom: { groupId: 'g', taskId: 'unrelated', title: null } }),
    thread('moved', { ...from('plan'), reportsTo: 'dm' }),
    telegram('dm'),
  ]

  it('stay under their chat, and only unrelated threads list below', () => {
    const { groups, rest } = chatsSection(tasks, (task) => task.host)
    const plan = groups.find((group) => group.key === 'a:ramu-chat')!
    expect(ids(plan.work.plan!).sort()).toEqual(['lapsed', 'lapsed-child', 'other-project', 'running'])
    expect(ids(groups.find((group) => group.key === 'a:tg')!.work.dm!)).toEqual(['moved'])
    expect(ids(rest).sort()).toEqual(['detached', 'own'])
  })

  it('stay with the chat in a narrowed list', () => {
    expect(ids(withTheirChats(tasks, (task) => task.id === 'lapsed'))).toEqual(['plan', 'lapsed'])
  })
})

describe('a thread started on another host', () => {
  const from = (taskId: string, host: string) => ({
    groupId: 'g',
    kind: 'thread' as const,
    taskId,
    sessionId: 's',
    title: '',
    host,
  })
  const own = (taskId: string) => ({ groupId: 'g', kind: 'thread' as const, taskId, sessionId: 's', title: '' })
  const tasks = [
    // The other host's threads come first: the order the hosts arrive in must not matter.
    thread('there', { host: 'b', startedFrom: from('plan', 'A') }),
    thread('there-helper', { host: 'b', startedFrom: own('there') }),
    thread('by-helper', { host: 'b', startedFrom: from('helper', 'A') }),
    thread('unrelated', { host: 'b' }),
    chat('plan', { startedElsewhere: ['there', 'gone'] }),
    thread('helper', { reportsTo: 'plan', startedElsewhere: ['by-helper'] }),
  ]

  it('lists under the chat that started it, with what it and the chat’s own threads started', () => {
    const { groups, rest } = chatsSection(tasks, (task) => task.host)
    expect(ids(groups[0]!.work['plan']!)).toEqual(['there', 'there-helper', 'by-helper', 'helper'])
    expect(ids(rest)).toEqual(['unrelated'])
  })

  it('brings its chat and the threads between into a narrowed list', () => {
    expect(ids(withTheirChats(tasks, (task) => task.id === 'there-helper'))).toEqual(['there', 'there-helper', 'plan'])
    expect(ids(withTheirChats(tasks, (task) => task.id === 'by-helper'))).toEqual(['by-helper', 'plan', 'helper'])
  })

  it('stays among the threads when the chat’s host is not listed', () => {
    const { rest } = chatsSection(
      tasks.filter((task) => task.host === 'b'),
      (task) => task.host,
    )
    expect(ids(rest)).toEqual(['there', 'there-helper', 'by-helper', 'unrelated'])
  })
})

describe('rows whose ids name their host', () => {
  // A phone keeps `<host>:<id>`; the host's links between threads keep its own ids.
  const row = (hostId: string, own: Partial<Listed> = {}) => thread(`a:${hostId}`, own)

  it('still list under their chat, matched by the id the host knows them by', () => {
    const tasks = [
      chat('a:plan'),
      row('fix', { reportsTo: 'plan' }),
      row('sub', { reportsTo: 'fix', startedFrom: { groupId: 'g', taskId: 'fix', title: null } }),
    ]
    const { groups, rest } = chatsSection(
      tasks,
      (task) => task.host,
      (task) => task.id.slice(2),
    )
    expect(ids(groups[0]!.work['a:plan']!)).toEqual(['a:fix', 'a:sub'])
    expect(rest).toEqual([])
  })
})

describe('withTheirChats', () => {
  const titled = (words: string) => (task: Listed) => task.id.includes(words)

  it('keeps the chat a matching thread reports to, so the thread stays under it and not in the threads below', () => {
    const tasks = [chat('plan'), thread('fix-login', { reportsTo: 'plan' }), thread('fix-own'), chat('ideas')]
    const kept = withTheirChats(tasks, titled('fix'))
    expect(ids(kept)).toEqual(['plan', 'fix-login', 'fix-own'])
    const { groups, rest } = chatsSection(kept, (task) => task.host)
    expect(ids(groups[0]!.work.plan!)).toEqual(['fix-login'])
    expect(ids(rest)).toEqual(['fix-own'])
  })

  it('keeps a matching chat without its threads that do not match, and nothing when nothing matches', () => {
    const tasks = [chat('plan'), thread('fix', { reportsTo: 'plan' }), thread('own')]
    expect(ids(withTheirChats(tasks, titled('plan')))).toEqual(['plan'])
    expect(withTheirChats(tasks, () => false)).toEqual([])
    expect(withTheirChats(tasks, () => true)).toEqual(tasks)
  })

  it('leaves a thread among the threads when its chat is gone or it reports to a thread', () => {
    // The chat was deleted or archived, so the host's listed threads no longer hold it.
    const orphan = withTheirChats([thread('fix', { reportsTo: 'gone' }), thread('lead')], titled('fix'))
    expect(ids(orphan)).toEqual(['fix'])
    expect(ids(chatsSection(orphan, (task) => task.host).rest)).toEqual(['fix'])
    // A thread another thread started does not bring that thread back into a narrowed list.
    const tasks = [thread('lead'), thread('fix', { reportsTo: 'lead' })]
    expect(ids(withTheirChats(tasks, titled('fix')))).toEqual(['fix'])
  })
})

describe('chatsLayout', () => {
  const { groups } = chatsSection([telegram('dm'), chat('plan')], (task) => task.host)

  it('shows the heading while a host keeps chats on, and Start a chat only when it has none', () => {
    expect(chatsLayout(groups, ['a'], () => true, 'a')).toMatchObject({ shown: true, heading: true, startRow: false })
    const fresh = chatsLayout([], ['a'], () => true, 'a')
    expect(fresh).toMatchObject({ shown: true, heading: true, chatHost: 'a', startRow: true })
  })

  it('hides the chats in the app while they are off, or on a host too old to say, and keeps chat apps', () => {
    const off = chatsLayout(groups, ['a'], () => false, 'a')
    expect(off).toMatchObject({ shown: true, heading: false, chatHost: null, startRow: false })
    expect(off.groups.map((group) => group.kind)).toEqual(['chat-app'])
    expect(chatsLayout([], ['a'], () => undefined, 'a').shown).toBe(false)
  })

  it('starts a chat on the host on screen when it keeps chats, else on the first that does', () => {
    expect(chatsLayout([], ['a', 'b'], (host) => host === 'b', 'a').chatHost).toBe('b')
    expect(chatsLayout([], ['a', 'b'], () => true, 'b').chatHost).toBe('b')
  })
})

describe('chatsAttention', () => {
  it('marks the folded heading amber before working', () => {
    expect(chatsAttention(['idle', 'running', 'needs-you'] as const, (need) => need)).toBe('needs-you')
    expect(chatsAttention(['idle', 'running'] as const, (need) => need)).toBe('running')
    expect(chatsAttention(['idle'] as const, (need) => need)).toBeNull()
  })
})

describe('isQuietReply', () => {
  it('is only (quiet) on its own', () => {
    expect(isQuietReply(' (quiet)\n')).toBe(true)
    expect(isQuietReply('(Quiet)')).toBe(true)
    expect(isQuietReply('(quiet) but here is news')).toBe(false)
    expect(isQuietReply('')).toBe(false)
  })
})

describe('chatsParts', () => {
  type Timed = Listed & Pick<Task, 'lastActiveAt'>
  const at = (task: Listed, lastActiveAt: number): Timed => ({ ...task, lastActiveAt })
  const parts = (tasks: Timed[]) => chatsParts(chatsSection(tasks, (task) => task.host).groups)
  const shape = (rows: { task: { id: string }; depth: number }[]) =>
    rows.map((row) => `${'  '.repeat(row.depth)}${row.task.id}`)

  it('lists every host’s chats in the app as one list by recency, with no group between hosts', () => {
    const { own, apps } = parts([
      at(chat('old-a'), 1),
      at(chat('new-b', { host: 'b' }), 9),
      at(chat('mid-a'), 5),
      at(thread('helper', { reportsTo: 'mid-a' }), 99),
    ])
    expect(shape(own)).toEqual(['new-b', 'mid-a', '  helper', 'old-a'])
    expect(apps).toEqual([])
  })

  it('gives each linked chat app a group of its own, counted, the most recently active first inside', () => {
    const slack = (id: string) => thread(id, { projectId: NO_PROJECT, channel: { id: 'sl', name: 'Slack' } })
    const { own, apps } = parts([
      at(telegram('tg-old'), 1),
      at(chat('mine'), 3),
      at(slack('sl-1'), 2),
      at(telegram('tg-new'), 8),
      at(thread('tg-helper', { reportsTo: 'tg-old' }), 50),
    ])
    expect(shape(own)).toEqual(['mine'])
    expect(apps.map((part) => [part.group.name, part.count, shape(part.rows)])).toEqual([
      ['Telegram', 2, ['tg-new', 'tg-old', '  tg-helper']],
      ['Slack', 1, ['sl-1']],
    ])
    // The count is of conversations: a thread one started is not another.
    expect(apps.every((part) => !part.namesHost)).toBe(true)
  })

  it('keeps pinned chats on top of their own list, newest pin first, with their threads under them', () => {
    const pinned = (task: Listed, lastActiveAt: number, pinnedAt: number) => ({ ...at(task, lastActiveAt), pinnedAt })
    const { own, apps } = parts([
      at(chat('recent'), 9),
      pinned(chat('first-pin'), 1, 100),
      pinned(chat('last-pin'), 2, 200),
      at(thread('helper', { reportsTo: 'first-pin' }), 3),
      at(telegram('tg-new'), 8),
      pinned(telegram('tg-pinned'), 1, 50),
    ])
    expect(shape(own)).toEqual(['last-pin', 'first-pin', '  helper', 'recent'])
    expect(shape(apps[0]!.rows)).toEqual(['tg-pinned', 'tg-new'])
  })

  it('names the host on a group only when another host links an app of the same name', () => {
    const { apps } = parts([
      at(telegram('a-tg'), 1),
      at(telegram('b-tg', { host: 'b' }), 2),
      at(thread('b-sl', { host: 'b', projectId: NO_PROJECT, channel: { id: 'sl', name: 'Slack' } }), 3),
    ])
    expect(apps.map((part) => [part.group.key, part.namesHost])).toEqual([
      ['a:tg', true],
      ['b:tg', true],
      ['b:sl', false],
    ])
    expect(chatAppFoldKey(apps[0]!.group)).not.toBe(chatAppFoldKey(apps[1]!.group))
  })
})

describe('a folded chat app group opening by itself', () => {
  const need = (task: { id: string; need?: 'needs-you' | 'running' }) => task.need ?? 'idle'
  const row = (id: string, state?: 'needs-you' | 'running', depth = 0) => ({ task: { id, need: state }, depth })

  it('reads the threads inside that need the person, a chat’s own threads included', () => {
    expect(needingIn([row('a', 'needs-you'), row('b', 'running'), row('c'), row('d', 'needs-you', 1)], need)).toEqual([
      'a',
      'd',
    ])
  })

  it('opens when a chat starts needing the person, not on the first read and not for one already needing them', () => {
    expect(newlyNeeding(null, ['a'])).toBe(false)
    expect(newlyNeeding(new Set(), ['a'])).toBe(true)
    expect(newlyNeeding(new Set(['a']), ['a'])).toBe(false)
    expect(newlyNeeding(new Set(['a']), ['a', 'b'])).toBe(true)
    expect(newlyNeeding(new Set(['a']), [])).toBe(false)
  })

  it('opens only the folded groups with a new need, across reads of the whole list', () => {
    const seen = new Map<string, ReadonlySet<string>>()
    const read = (groups: [key: string, folded: boolean, needing: string[]][]) =>
      chatAppsToOpen(
        seen,
        groups.map(([key, folded, needing]) => ({ key, folded, needing })),
      )
    // The first read opens nothing: the person folded it knowing what was inside.
    expect(
      read([
        ['tg', true, ['x']],
        ['sl', true, []],
      ]),
    ).toEqual([])
    expect(
      read([
        ['tg', true, ['x']],
        ['sl', true, ['y']],
      ]),
    ).toEqual(['sl'])
    // Folded again while it still needs them, it stays folded; an open group has nothing to open.
    expect(
      read([
        ['tg', true, ['x']],
        ['sl', true, ['y']],
      ]),
    ).toEqual([])
    expect(
      read([
        ['tg', false, ['x', 'z']],
        ['sl', true, ['y']],
      ]),
    ).toEqual([])
    // A group that left the list is read afresh when it returns.
    expect(read([['sl', true, ['y']]])).toEqual([])
    expect(
      read([
        ['tg', true, ['x', 'z', 'new']],
        ['sl', true, ['y']],
      ]),
    ).toEqual([])
    expect(
      read([
        ['tg', true, ['x', 'z', 'new', 'newer']],
        ['sl', true, ['y']],
      ]),
    ).toEqual(['tg'])
  })
})

describe('chatHostOf', () => {
  const on = (hosts: Record<string, boolean | undefined>) => (host: string) => hosts[host]
  it('starts a chat on the preferred host when it keeps chats', () => {
    expect(chatHostOf(['a', 'b'], on({ a: true, b: true }), 'b')).toBe('b')
  })
  it('falls back to another shown host that keeps chats', () => {
    expect(chatHostOf(['a', 'b'], on({ a: true, b: false }), 'b')).toBe('a')
  })
  it('offers no chat while no host is known to keep them', () => {
    expect(chatHostOf(['a', 'b'], on({ a: false, b: undefined }), 'a')).toBeNull()
    expect(chatHostOf([], on({}), null)).toBeNull()
  })
})

describe('chatHostBlock', () => {
  it('offers an online host with chats on or not yet known', () => {
    expect(chatHostBlock(true, true)).toBeNull()
    expect(chatHostBlock(true, undefined)).toBeNull()
  })
  it('says why a host cannot take a new chat, away before chats off', () => {
    expect(chatHostBlock(true, false)).toBe('chats-off')
    expect(chatHostBlock(false, true)).toBe('offline')
    expect(chatHostBlock(false, false)).toBe('offline')
  })
})
