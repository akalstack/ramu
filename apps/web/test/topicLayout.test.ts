import { describe, expect, it } from 'vitest'
import type { RamuTopic, TopicChannelBinding } from '@ramu/shared/types'
import { listLayout } from '@ramu/shared/topicList'
import { arrangedTopics, arrangement, dropFolder, dropTopic } from '../src/ramu/topicLayout'

const binding: TopicChannelBinding = { channelId: 'tg', conversationId: 'g', thread: '', name: 'Team' }
const topic = (id: string, extra: Partial<RamuTopic> = {}): RamuTopic => ({
  id,
  taskId: `chat-${id}`,
  title: id,
  projects: [],
  createdAt: 0,
  closedAt: null,
  threadIds: [],
  channels: [],
  ...extra,
})
const topics = [
  topic('a'),
  topic('b'),
  topic('c', { folderId: 'work' }),
  topic('team', { channels: [binding] }),
  topic('ops', { channels: [binding], folderId: 'work' }),
  topic('lost', { folderId: 'deleted' }),
]
const folders = [
  { id: 'work', title: 'Work' },
  { id: 'later', title: 'Later' },
]
const layout = listLayout(topics, folders)
const channel = (id: string) => id === 'team' || id === 'ops'

describe('listLayout', () => {
  it('splits own topics, folders and channel topics, and treats a missing folder as none', () => {
    expect(layout).toEqual({
      top: ['a', 'b', 'lost'],
      folders: [
        { id: 'work', topicIds: ['c', 'ops'] },
        { id: 'later', topicIds: [] },
      ],
      channels: ['team'],
    })
  })
})

describe('dropTopic', () => {
  it('reorders within a list, taking the place of the topic it lands on', () => {
    expect(dropTopic(layout, 'a', { kind: 'topic', id: 'b' }, channel)?.top).toEqual(['b', 'a', 'lost'])
    expect(dropTopic(layout, 'lost', { kind: 'topic', id: 'a' }, channel)?.top).toEqual(['lost', 'a', 'b'])
  })

  it('moves a topic into a folder, last when dropped on the folder, or before the topic it lands on', () => {
    expect(dropTopic(layout, 'a', { kind: 'folder', id: 'later' }, channel)?.folders[1]).toEqual({
      id: 'later',
      topicIds: ['a'],
    })
    const next = dropTopic(layout, 'b', { kind: 'topic', id: 'ops' }, channel)
    expect(next?.top).toEqual(['a', 'lost'])
    expect(next?.folders[0]?.topicIds).toEqual(['c', 'b', 'ops'])
  })

  it('takes a topic out of its folder onto the top level', () => {
    const next = dropTopic(layout, 'c', { kind: 'topic', id: 'a' }, channel)
    expect(next?.top).toEqual(['c', 'a', 'b', 'lost'])
    expect(next?.folders[0]?.topicIds).toEqual(['ops'])
    expect(dropTopic(layout, 'c', { kind: 'top' }, channel)?.top).toEqual(['a', 'b', 'lost', 'c'])
  })

  it('returns a channel topic leaving a folder to Channels, and never puts an own topic there', () => {
    const out = dropTopic(layout, 'ops', { kind: 'topic', id: 'a' }, channel)
    expect(out?.channels).toEqual(['team', 'ops'])
    expect(out?.top).toEqual(layout.top)
    expect(dropTopic(layout, 'a', { kind: 'topic', id: 'team' }, channel)).toBeNull()
  })

  it('changes nothing for a drop on itself, in its own place, or on a folder it is already in', () => {
    expect(dropTopic(layout, 'a', { kind: 'topic', id: 'a' }, channel)).toBeNull()
    expect(dropTopic(layout, 'c', { kind: 'folder', id: 'work' }, channel)).toBeNull()
    expect(dropTopic(layout, 'a', { kind: 'folder', id: 'gone' }, channel)).toBeNull()
  })
})

describe('dropFolder', () => {
  it('reorders folders and ignores a drop on itself', () => {
    expect(dropFolder(layout, 'later', 'work')?.folders.map((folder) => folder.id)).toEqual(['later', 'work'])
    expect(dropFolder(layout, 'work', 'work')).toBeNull()
  })
})

describe('arrangement', () => {
  it('sends every topic in list order with its folder, and the folders in order', () => {
    expect(arrangement(layout)).toEqual({
      folderIds: ['work', 'later'],
      topics: [
        { id: 'a', folderId: null },
        { id: 'b', folderId: null },
        { id: 'lost', folderId: null },
        { id: 'c', folderId: 'work' },
        { id: 'ops', folderId: 'work' },
        { id: 'team', folderId: null },
      ],
    })
  })

  it('shows a drop at once by reordering topics and setting their folders', () => {
    const next = dropTopic(layout, 'c', { kind: 'top' }, channel)!
    const shown = arrangedTopics(topics, next)
    expect(shown.map((entry) => [entry.id, entry.folderId])).toEqual([
      ['a', undefined],
      ['b', undefined],
      ['lost', undefined],
      ['c', undefined],
      ['ops', 'work'],
      ['team', undefined],
    ])
  })
})
