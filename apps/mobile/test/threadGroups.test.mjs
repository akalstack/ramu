import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  groupKey,
  groupKeys,
  groupThreads,
  identityChoices,
  identityOfProject,
  moveProject,
  splitChannels,
  splitDone,
} from '../src/runtime/threadGroups.ts'

const thread = (id, projectId, lastActiveAt, status = 'idle', computerId = 'a') => ({
  id,
  computerId,
  projectId,
  status,
  lastActiveAt,
})
const none = { limit: 3, expanded: new Set(), collapsed: new Set() }

test('home groups threads by project in the host’s own order, whatever is newest, with standalone threads at the bottom', () => {
  const projects = [
    { id: 'a:quiet', computerId: 'a' },
    { id: 'a:old', computerId: 'a' },
    { id: 'a:new', computerId: 'a' },
  ]
  const groups = groupThreads(
    [thread('o', 'a:old', 1), thread('n', 'a:new', 5), thread('s', 'no-project', 9)],
    projects,
    none,
  )
  assert.deepEqual(
    groups.map((group) => [group.projectId, group.threads.map((x) => x.id)]),
    [
      ['a:quiet', []],
      ['a:old', ['o']],
      ['a:new', ['n']],
      ['no-project', ['s']],
    ],
  )
  assert.equal(groups[3].project, undefined)
  assert.equal(groups[2].project, projects[2])
})

test('a capped group keeps every running, waiting or failed thread and reports what is hidden', () => {
  const list = [
    ...Array.from({ length: 6 }, (_, i) => thread(`h${i}`, 'a:p', 100 - i)),
    thread('wait', 'a:p', 10, 'needs-input'),
    thread('run', 'a:p', 9, 'running'),
    thread('fail', 'a:p', 8, 'failed'),
  ]
  const [group] = groupThreads(list, [{ id: 'a:p', computerId: 'a' }], none)
  assert.deepEqual(
    group.threads.map((x) => x.id),
    ['h0', 'h1', 'h2', 'wait', 'run', 'fail'],
  )
  assert.equal(group.total, 9)
  assert.equal(group.hidden, 3)
  assert.equal(group.running, 1)
  assert.equal(group.attention, 2)

  const key = groupKey('a', 'a:p')
  const open = groupThreads(list, [], { ...none, expanded: new Set([key]) })[0]
  assert.equal(open.threads.length, 9)
  assert.equal(open.hidden, 0)
  // Collapsed shows nothing, but the counts still tell the header that work needs attention.
  const closed = groupThreads(list, [], { ...none, collapsed: new Set([key]) })[0]
  assert.deepEqual(closed.threads, [])
  assert.equal(closed.attention, 2)
})

test('separated by host, standalone threads stay one group per host', () => {
  const groups = groupThreads(
    [thread('a1', 'no-project', 2, 'idle', 'a'), thread('b1', 'no-project', 1, 'idle', 'b')],
    [],
    none,
  )
  assert.deepEqual(
    groups.map((group) => [group.computerId, group.threads.map((x) => x.id)]),
    [
      ['a', ['a1']],
      ['b', ['b1']],
    ],
  )
  assert.notEqual(groups[0].key, groups[1].key)
})

test('with hosts merged, every host’s standalone threads are one group, last, that caps, opens and folds as one', () => {
  const threads = [
    thread('b1', 'no-project', 9, 'idle', 'b'),
    thread('a1', 'no-project', 8, 'idle', 'a'),
    thread('lost', 'a:gone', 7),
    thread('b2', 'no-project', 6, 'idle', 'b'),
    thread('a2', 'no-project', 5, 'idle', 'a'),
    thread('b3', 'no-project', 1, 'running', 'b'),
  ]
  const merge = (options = {}) =>
    groupThreads(threads, [{ id: 'a:p', computerId: 'a' }], { ...none, mergeHosts: true, ...options })
  const groups = merge()
  // A project the list does not know comes before them and is never merged with another host's.
  assert.deepEqual(
    groups.map((group) => [group.projectId, group.threads.map((x) => x.id), group.hidden]),
    [
      ['a:p', [], 0],
      ['a:gone', ['lost'], 0],
      ['no-project', ['b1', 'a1', 'b2', 'b3'], 1],
    ],
  )
  const { key } = groups[2]
  assert.equal(groupKeys([], true)('a', 'no-project'), key)
  assert.equal(groupKeys([], true)('b', 'no-project'), key)
  assert.deepEqual(
    merge({ expanded: new Set([key]) })[2].threads.map((x) => x.id),
    ['b1', 'a1', 'b2', 'a2', 'b3'],
  )
  const closed = merge({ collapsed: new Set([key]) })[2]
  assert.deepEqual([closed.threads, closed.total, closed.running], [[], 5, 1])
})

test('threads marked done leave their projects for one Done list, most recently finished first', () => {
  const { open, done } = splitDone([
    { id: 'a', doneAt: null },
    { id: 'b', doneAt: 10 },
    { id: 'c', doneAt: 30 },
    { id: 'd' },
  ])
  assert.deepEqual(
    open.map((thread) => thread.id),
    ['a', 'd'],
  )
  assert.deepEqual(
    done.map((thread) => thread.id),
    ['c', 'b'],
  )
})

test('a project moves one place in its host’s order, and not past either end', () => {
  assert.deepEqual(moveProject(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c'])
  assert.deepEqual(moveProject(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b'])
  assert.equal(moveProject(['a', 'b', 'c'], 'a', -1), null)
  assert.equal(moveProject(['a', 'b', 'c'], 'c', 1), null)
  assert.equal(moveProject(['a', 'b'], 'gone', 1), null)
})

test('one repository on two hosts is one group, led by the host it was last worked on', () => {
  const projects = [
    { id: 'a:ramu', computerId: 'a', repository: 'github.com/akalstack/ramu' },
    { id: 'a:local', computerId: 'a' },
    { id: 'b:ramu', computerId: 'b', repository: 'github.com/akalstack/ramu' },
  ]
  const threads = [
    thread('old', 'a:ramu', 1, 'idle', 'a'),
    thread('new', 'b:ramu', 5, 'idle', 'b'),
    thread('mine', 'a:local', 3, 'idle', 'a'),
  ]
  const merged = groupThreads(threads, projects, { ...none, mergeHosts: true })
  assert.deepEqual(
    merged.map((group) => [group.computerId, group.threads.map((x) => x.id), group.members?.length ?? 1]),
    [
      // Newest first inside the group, and its menu and New thread go to the host worked on last.
      ['b', ['new', 'old'], 2],
      // A project with no remote stays its own, under its host.
      ['a', ['mine'], 1],
    ],
  )
  // One host's list never merges: the same repository is one group per host.
  assert.equal(groupThreads(threads, projects, none).length, 3)
})

test('a thread’s group key is its repository’s when hosts merge, so its folded runs open with the merged group', () => {
  const projects = [
    { id: 'a:ramu', computerId: 'a', repository: 'github.com/akalstack/ramu' },
    { id: 'b:ramu', computerId: 'b', repository: 'github.com/akalstack/ramu' },
    { id: 'a:local', computerId: 'a' },
  ]
  const merged = groupKeys(projects, true)
  assert.equal(merged('a', 'a:ramu'), merged('b', 'b:ramu'))
  assert.equal(merged('a', 'a:local'), groupKey('a', 'a:local'))
  // Unmerged, and a project the list does not know, keep the host's own key.
  assert.equal(groupKeys(projects, false)('b', 'b:ramu'), groupKey('b', 'b:ramu'))
  assert.equal(merged('c', 'gone'), groupKey('c', 'gone'))
  const [group] = groupThreads([thread('t', 'b:ramu', 1, 'idle', 'b')], projects, { ...none, mergeHosts: true })
  assert.equal(group.key, merged('b', 'b:ramu'))
})

test('a channel’s Can ask threads, and threads they started, list under the channel by name, apart from projects', () => {
  const chat = (id, extra = {}, computerId = 'a') => ({
    id: `${computerId}:${id}`,
    taskId: id,
    computerId,
    projectId: 'a:p',
    status: 'idle',
    lastActiveAt: 1,
    ...extra,
  })
  const telegram = { id: 'c1', name: 'Telegram @ramu_bot' }
  const ramu = chat('ramu', { kind: 'ramu-chat' })
  const asked = chat('asked', { channel: telegram, lastActiveAt: 5 })
  const review = chat('review', { startedFrom: { groupId: 'g', taskId: 'asked' }, lastActiveAt: 9 })
  const fromChat = chat('fromChat', { startedFrom: { groupId: 'g', taskId: 'ramu' } })
  const mine = chat('mine')
  const slack = chat('slack', { channel: { id: 'c2', name: 'Slack Ramu' } }, 'b')
  // Same channel id on another host is another channel.
  const otherHost = chat('other', { channel: { id: 'c1', name: 'Discord Ramu' } }, 'b')
  const all = [ramu, asked, review, fromChat, mine, slack, otherHost]
  const shown = all.filter((x) => x !== ramu)
  const { rest, channels } = splitChannels(shown, all, { limit: 3, expanded: new Set() })
  assert.deepEqual(
    rest.map((x) => x.taskId),
    ['fromChat', 'mine'],
  )
  assert.deepEqual(
    channels.map((group) => [group.name, group.threads.map((x) => x.taskId)]),
    [
      ['Discord Ramu', ['other']],
      ['Slack Ramu', ['slack']],
      ['Telegram @ramu_bot', ['review', 'asked']],
    ],
  )
  // Capped like a project, with active threads always shown, until opened.
  const many = Array.from({ length: 5 }, (_, i) => chat(`t${i}`, { channel: telegram, lastActiveAt: 10 - i }))
  many[4].status = 'needs-input'
  const capped = splitChannels(many, many, { limit: 2, expanded: new Set() }).channels[0]
  assert.deepEqual(
    capped.threads.map((x) => x.taskId),
    ['t0', 't1', 't4'],
  )
  assert.equal(capped.hidden, 2)
  assert.equal(splitChannels(many, many, { limit: 2, expanded: new Set([capped.key]) }).channels[0].hidden, 0)
})

test('identities to filter by span the shown hosts by id, from two of them, and each project reads its own host', () => {
  const snapshot = (identities, projects) => ({
    settings: { identities: identities.map(([id, name]) => ({ id, name })) },
    projects: projects.map(([projectId, identityId]) => ({ projectId, identityId })),
  })
  const snapshots = new Map([
    ['a', snapshot([['work', 'Work']], [['p', 'work']])],
    [
      'b',
      snapshot(
        [
          ['work', 'Work'],
          ['home', 'Home'],
        ],
        [['p', 'home']],
      ),
    ],
  ])
  assert.equal(identityChoices(snapshots, ['a']), null)
  assert.deepEqual(
    identityChoices(snapshots, ['a', 'b']).map((identity) => identity.name),
    ['Work', 'Home'],
  )
  // A host with one identity still names it, so narrowing to Work keeps that host's projects.
  assert.equal(identityOfProject(snapshots, 'a', 'a:p'), 'work')
  assert.equal(identityOfProject(snapshots, 'b', 'b:p'), 'home')
  assert.equal(identityOfProject(snapshots, 'c', 'c:p'), undefined)
  assert.equal(identityOfProject(snapshots, 'a', 'no-project'), undefined)
})
