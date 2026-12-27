import { describe, expect, it } from 'vitest'
import { IN_APP_CHAT_ID } from '../src/chat/conversations'
import {
  foldThreadMenu,
  stoppableStarted,
  threadMenu,
  threadMenuFacts,
  threadStopFacts,
  type ThreadMenuFacts,
} from '../src/chat/threadMenu'
import { byNoun, threadNoun } from '../src/chat/threadNoun'
import { indonesian } from '../src/locales/id'
import { NO_PROJECT, type Task } from '../src/types/workspace'

const labels = (facts: ThreadMenuFacts) => threadMenu(facts).map((group) => group.map((item) => item.label))

const task = (own: Partial<Task>) =>
  ({ projectId: 'project', status: 'idle', pinnedAt: null, doneAt: null, ...own }) as Task
const chat = task({ projectId: NO_PROJECT, channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true } })
const telegram = task({ projectId: NO_PROJECT, channel: { id: 'tg', name: 'Telegram', kept: true } })
const owner = { viewOnly: false }

describe('the one chat and thread menu', () => {
  it('gives a chat what a conversation needs, with Clear chat… and Delete… set apart', () => {
    expect(labels(threadMenuFacts(chat, owner))).toEqual([
      ['Rename…', 'Pin', 'Copy link', 'Copy conversation as text'],
      ['Project details'],
      ['Change model for this project and its threads…', 'Schedule a message…'],
      ['Archive'],
      ['Clear conversation…', 'Delete…'],
    ])
    expect(labels(threadMenuFacts(chat, { viewOnly: false, changeModel: false })).flat()).not.toContain(
      'Change model for this project and its threads…',
    )
    const destructive = threadMenu(threadMenuFacts(chat, owner))
      .flat()
      .filter((item) => item.danger)
      .map((item) => item.action)
    expect(destructive).toEqual(['clear-chat', 'delete'])
  })

  it('offers Pause, or Resume, in place of stopping the started threads where the host can pause', () => {
    const actions = (own: Partial<Task>) =>
      threadMenu(threadMenuFacts({ ...chat, ...own }, { ...owner, startedRunning: 2 }))
        .flat()
        .map((item) => item.action)
    expect(actions({})).toContain('stop-started')
    expect(actions({ paused: false })).toContain('pause')
    expect(actions({ paused: false })).not.toContain('stop-started')
    expect(actions({ paused: true })).toContain('resume')
    // A thread keeps its own stops: it is the chat that is paused.
    const thread = threadMenu(threadMenuFacts(task({ paused: true }), { ...owner, startedRunning: 2 })).flat()
    expect(thread.map((item) => item.action)).toContain('stop-started')
    expect(thread.map((item) => item.action)).not.toContain('resume')
  })

  it('never lists an action or a label twice, whatever the facts', () => {
    for (const subject of [chat, telegram, task({}), task({ projectId: NO_PROJECT })])
      for (const archived of [false, true])
        for (const viewOnly of [false, true]) {
          const menu = threadMenu({
            ...threadMenuFacts({ ...subject, status: archived ? 'archived' : 'idle' }, { viewOnly }),
            list: true,
            workspace: true,
            tabOpen: true,
            stoppable: true,
            startedRunning: 2,
            changeModel: true,
          }).flat()
          expect(new Set(menu.map((item) => item.action)).size).toBe(menu.length)
          expect(new Set(menu.map((item) => item.label)).size).toBe(menu.length)
        }
  })

  it('gives a thread its work actions, Pull requests… only with a repository', () => {
    expect(labels(threadMenuFacts(task({}), owner))).toEqual([
      ['Rename…', 'Pin', 'Copy link', 'Copy conversation as text'],
      ['Pull requests…', 'Schedule a message…', 'Follow in project…', 'Report a problem…'],
      ['Mark done', 'Archive'],
      ['Delete…'],
    ])
    expect(labels(threadMenuFacts(task({ projectId: NO_PROJECT }), owner)).flat()).not.toContain('Pull requests…')
    expect(
      labels(
        threadMenuFacts(task({ projectId: NO_PROJECT, pullRequest: { number: 1 } as Task['pullRequest'] }), owner),
      ).flat(),
    ).toContain('Pull requests…')
  })

  it('names the state it changes: Unpin, Reopen', () => {
    const flat = labels(threadMenuFacts(task({ pinnedAt: 1, doneAt: 2 }), owner)).flat()
    expect(flat).toContain('Unpin')
    expect(flat).toContain('Reopen')
    expect(flat).not.toContain('Mark done')
  })

  it('adds the desktop’s workspace actions and the list’s Select where they apply', () => {
    expect(labels(threadMenuFacts(task({}), { viewOnly: false, list: true, workspace: true, tabOpen: true }))).toEqual([
      ['Select'],
      ['Rename…', 'Rename workspace…', 'Pin', 'Copy link', 'Copy conversation as text'],
      ['Pull requests…', 'Schedule a message…', 'Follow in project…', 'Report a problem…'],
      ['Mark done', 'Archive', 'Close workspace'],
      ['Delete…'],
    ])
  })

  it('offers only Copy link, Unarchive and Delete… once archived, for a chat or a thread', () => {
    for (const archived of [task({ status: 'archived' }), { ...chat, status: 'archived' as const }])
      expect(labels(threadMenuFacts(archived, { viewOnly: false, list: true }))).toEqual([
        ['Copy link'],
        ['Unarchive'],
        ['Delete…'],
      ])
  })

  it('keeps a chat app’s linked conversation: cleared, never archived or deleted', () => {
    expect(labels(threadMenuFacts(telegram, owner))).toEqual([
      ['Rename…', 'Pin', 'Copy link', 'Copy conversation as text'],
      ['Project details'],
      ['Change model for this project and its threads…', 'Schedule a message…'],
      ['Clear conversation…'],
    ])
    // Once its app is unlinked it is an ordinary conversation that can go.
    const unlinked = { ...telegram, channel: { id: 'tg', name: 'Telegram' } }
    expect(labels(threadMenuFacts(unlinked, owner)).flat()).toEqual(expect.arrayContaining(['Archive', 'Delete…']))
    expect(threadMenuFacts(unlinked, owner).kind).toBe('chat-app')
  })

  it('gives a view-only device only what it can do: copy, see a project’s details, and close the tab', () => {
    expect(labels(threadMenuFacts(task({}), { viewOnly: true, list: true }))).toEqual([
      ['Copy link', 'Copy conversation as text'],
    ])
    expect(labels(threadMenuFacts(chat, { viewOnly: true, tabOpen: true }))).toEqual([
      ['Copy link', 'Copy conversation as text'],
      ['Project details'],
      ['Close tab'],
    ])
    expect(labels(threadMenuFacts(task({}), { viewOnly: true, tabOpen: true }))).toEqual([
      ['Copy link', 'Copy conversation as text'],
      ['Close workspace'],
    ])
  })

  it('has an Indonesian label for every action in every state', () => {
    const every = [
      { ...threadMenuFacts(task({}), { viewOnly: false, list: true, workspace: true, tabOpen: true }) },
      threadMenuFacts(task({ pinnedAt: 1, doneAt: 1 }), owner),
      threadMenuFacts(task({ status: 'archived' }), owner),
      threadMenuFacts(chat, owner),
    ].flatMap((facts) =>
      (['shown', 'hidden'] as const).flatMap((toolCalls) =>
        ['one', 'several'].flatMap((hosts) =>
          threadMenu(facts, {
            toolCalls,
            started: true,
            hosts: hosts === 'one' ? ['Mini'] : ['Mini', 'Studio'],
            mergeTarget: 'Source',
            branch: 'main',
          }).flat(),
        ),
      ),
    )
    expect(every.filter((item) => !Object.hasOwn(indonesian, item.label)).map((item) => item.label)).toEqual([])
  })

  /** Every state a chat's menu can be drawn in, on a list, in a tab, read-only, pinned or archived. */
  const chatStates = (conversation: Task) =>
    [{ viewOnly: false }, { viewOnly: false, list: true, tabOpen: true }, { viewOnly: true, tabOpen: true }].flatMap(
      (device) =>
        [conversation, { ...conversation, pinnedAt: 1 }, { ...conversation, status: 'archived' as const }].map(
          (state) => threadMenuFacts(state, device),
        ),
    )

  it('never says thread or workspace on a chat’s own actions, except bulk actions over its threads', () => {
    const unlinked = { ...telegram, channel: { id: 'tg', name: 'Telegram' } }
    for (const conversation of [chat, telegram, unlinked])
      for (const facts of chatStates(conversation))
        for (const item of threadMenu(facts).flat()) {
          expect(item.label).not.toMatch(/workspace/i)
          expect(indonesian[item.label] ?? '').not.toMatch(/workspace/i)
          if (item.action === 'change-model' || item.action === 'stop-started') continue
          expect(item.label).not.toMatch(/thread/i)
          expect(indonesian[item.label] ?? '').not.toMatch(/thread/i)
        }
  })

  it('keeps a thread’s menu about the thread and its workspace', () => {
    const flat = labels(threadMenuFacts(task({}), { viewOnly: false, workspace: true, tabOpen: true })).flat()
    expect(flat).toEqual(
      expect.arrayContaining(['Rename workspace…', 'Close workspace', 'Mark done', 'Follow in project…']),
    )
  })
})

describe('the menu with the conversation’s own actions', () => {
  const conversation = { toolCalls: 'shown' as const, started: true, hosts: ['Mini'], branch: 'main' }
  const actions = (facts: ThreadMenuFacts, more = {}) =>
    threadMenu(facts, { ...conversation, ...more }).map((group) => group.map((item) => item.action))

  it('leaves out what does not apply rather than greying it out', () => {
    const facts = threadMenuFacts(task({}), owner)
    expect(actions(facts)[1]).toEqual(['continue', 'continue-host'])
    expect(actions(facts, { hosts: [] })[1]).toEqual(['continue'])
    expect(actions(facts, { started: false }).flat()).not.toContain('continue')
    expect(actions(facts, { mergeTarget: 'Source' })[1]).toEqual(['continue', 'continue-host', 'merge-back'])
  })

  it('leaves the folder, host and branch actions to the row under the message box, where that row shows', () => {
    const own = threadMenuFacts(task({ contextItems: 1 }), owner)
    const moved = ['copy-branch', 'continue-host']
    expect(actions(own).flat()).toEqual(expect.arrayContaining(moved))
    expect(actions(own, { placeRow: true }).flat()).toEqual(
      actions(own)
        .flat()
        .filter((action) => !moved.includes(action)),
    )
    // Without a message box there is no row, so the menu keeps them.
    for (const facts of [
      { ...own, viewOnly: true },
      { ...own, archived: true },
    ])
      expect(actions(facts, { placeRow: true })).toEqual(actions(facts))
  })

  it('leads to a project’s details from every menu, on a device that only reads too, and never for a thread', () => {
    const project = task({
      projectId: NO_PROJECT,
      channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true },
      contextItems: 1,
    })
    for (const device of [owner, { ...owner, viewOnly: true }]) {
      expect(actions(threadMenuFacts(project, device), { placeRow: true }).flat()).toContain('details')
      expect(actions(threadMenuFacts(task({}), device)).flat()).not.toContain('details')
    }
    // Its context has no place under the message box, so the menu keeps it.
    expect(actions(threadMenuFacts(project, owner), { placeRow: true }).flat()).toContain('context')
  })

  it('keeps an archived thread readable, then offers to bring it back or delete it', () => {
    expect(actions(threadMenuFacts(task({ status: 'archived' }), owner))).toEqual([
      ['copy-link', 'copy', 'copy-branch'],
      ['continue', 'continue-host'],
      ['find', 'tool-calls', 'agents', 'aside'],
      ['archive'],
      ['delete'],
    ])
  })

  it('folds three or more entries that belong together, where the first of them stood', () => {
    const [organise, onward] = threadMenu(threadMenuFacts(task({}), owner), conversation)
    expect(foldThreadMenu(organise!).map((entry) => ('items' in entry ? entry.label : entry.action))).toEqual([
      'rename',
      'pin',
      'Copy',
    ])
    expect(foldThreadMenu(onward!)).toEqual(onward)
  })
})

describe('the chat or thread noun', () => {
  it('calls Chat in Ramu and a chat app’s conversation a chat, and work a thread', () => {
    expect(threadNoun(chat)).toBe('chat')
    expect(threadNoun(telegram)).toBe('chat')
    expect(threadNoun(task({}))).toBe('thread')
    // A thread with no project is still a thread: only a conversation is a chat.
    expect(threadNoun(task({ projectId: NO_PROJECT }))).toBe('thread')
    expect(byNoun(threadNoun(chat), 'Delete project', 'Delete thread')).toBe('Delete project')
    expect(byNoun(threadNoun(task({})), 'Delete project', 'Delete thread')).toBe('Delete thread')
  })
})

it('offers Stop for a running started thread and Stop all with its count', () => {
  const facts = threadMenuFacts(task({}), { viewOnly: false, stoppable: true, startedRunning: 3 })
  const stops = threadMenu(facts)
    .flat()
    .filter((item) => item.icon === 'stop')
  expect(stops.map((item) => [item.action, item.label, item.values])).toEqual([
    ['stop', 'Stop thread', undefined],
    ['stop-started', 'Stop all started threads ({0})', { 0: 3 }],
  ])
  expect(stops.every((item) => item.label in indonesian)).toBe(true)
})

it('counts what Stop all stops: the whole tree with a turn to stop, and offers one thread its own Stop', () => {
  const at = (id: string, parent: string | null, status: Task['status'], patch: Partial<Task> = {}) =>
    ({
      id,
      status,
      doneAt: null,
      ...(parent ? { startedFrom: { taskId: parent, title: parent } } : {}),
      ...patch,
    }) as Task
  const tasks = [
    at('chat', null, 'idle'),
    at('a', 'chat', 'running'),
    at('b', 'chat', 'idle'),
    at('b1', 'b', 'needs-input'),
    at('c', 'chat', 'running', { doneAt: 1 }),
  ]
  expect(stoppableStarted('chat', tasks)).toBe(2)
  // One that starts by itself after another thread is stopped too; once it ran, only a turn counts.
  const after = at('d', 'chat', 'idle', { waitsOn: { threadId: 'a' } })
  expect(stoppableStarted('chat', [...tasks, after])).toBe(3)
  expect(stoppableStarted('chat', [...tasks, { ...after, executionState: 'idle' }])).toBe(2)
  expect(threadStopFacts(tasks[1]!, tasks)).toEqual({ stoppable: true, startedRunning: 0 })
  expect(threadStopFacts(tasks[0]!, tasks)).toEqual({ stoppable: false, startedRunning: 2 })
})

it('offers context on a project whose host keeps it, and nowhere else', () => {
  const offered = (own: Partial<Task>, viewOnly = false) =>
    threadMenu(threadMenuFacts({ ...chat, ...own }, { viewOnly }))
      .flat()
      .some((item) => item.action === 'context')
  expect(offered({ contextItems: 0 })).toBe(true)
  expect(offered({})).toBe(false)
  expect(offered({ contextItems: 2 }, true)).toBe(false)
})

it('offers instructions to a chat whose host has them, and to a thread that started with some', () => {
  const entry = (own: Partial<Task>, viewOnly = false) =>
    threadMenu(threadMenuFacts({ ...chat, ...own }, { viewOnly }))
      .flat()
      .find((item) => item.action === 'instructions')?.label
  expect(entry({ instructions: 'none' })).toBe('Instructions…')
  expect(entry({ instructions: 'set' })).toBe('Instructions…')
  // An older host says nothing about them, so nothing is offered.
  expect(entry({})).toBeUndefined()
  expect(entry({ instructions: 'set' }, true)).toBeUndefined()
  expect(
    threadMenu(threadMenuFacts(task({ instructions: 'started' }), owner))
      .flat()
      .find((item) => item.action === 'instructions')?.label,
  ).toBe('Project instructions')
})
