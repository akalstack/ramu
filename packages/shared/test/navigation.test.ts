import { describe, expect, it } from 'vitest'
import {
  adjacentItem,
  originOfSection,
  placeThread,
  type NavOrigin,
  type NavPlacement,
  type NavThread,
} from '../src/navigation'

const thread: NavThread = { taskId: 't1' }
const mainChat: NavThread = { taskId: 'chat', conversation: { topicId: null } }
const topicChat: NavThread = { taskId: 'topic-chat', conversation: { topicId: 'topic' } }

const origins: Record<string, NavOrigin> = {
  'needs-you': { kind: 'needs-you' },
  'main chat': { kind: 'ramu', topicId: null },
  topic: { kind: 'ramu', topicId: 'topic' },
  threads: { kind: 'threads' },
  none: { kind: 'none' },
}

const inThreads: NavPlacement = { center: 'thread', section: 'threads', header: { kind: 'thread' } }
const chat = (topicId: string | null): NavPlacement => ({ center: 'ramu-chat', topicId })

const table: [origin: keyof typeof origins, target: NavThread, expected: NavPlacement][] = [
  // Needs you keeps its list beside whatever it opens, with a link to the thread's home.
  ['needs-you', thread, { center: 'thread', section: 'needs-you', header: { kind: 'show-in', home: 'threads' } }],
  ['needs-you', topicChat, { center: 'thread', section: 'needs-you', header: { kind: 'show-in', home: 'chat' } }],
  ['needs-you', mainChat, { center: 'thread', section: 'needs-you', header: { kind: 'show-in', home: 'chat' } }],
  // Ramu keeps its list beside a thread opened from a chat, with a breadcrumb back to that chat.
  ['main chat', thread, { center: 'thread', section: 'ramu', header: { kind: 'breadcrumb', topicId: null } }],
  ['topic', thread, { center: 'thread', section: 'ramu', header: { kind: 'breadcrumb', topicId: 'topic' } }],
  // A conversation is never a thread pane outside Needs you: it opens as Ramu's chat on its own topic.
  ['main chat', topicChat, chat('topic')],
  ['topic', mainChat, chat(null)],
  ['threads', topicChat, chat('topic')],
  ['none', mainChat, chat(null)],
  // Threads, and entry points with no place of their own, open the thread in its home list.
  ['threads', thread, inThreads],
  ['none', thread, inThreads],
]

describe('placeThread', () => {
  it.each(table)('from %s opens %o', (origin, target, expected) => {
    expect(placeThread({ thread: target, origin: origins[origin]! })).toEqual(expected)
  })
})

describe('originOfSection', () => {
  it('names the section a list belongs to', () => {
    expect(originOfSection('needs-you', 'x')).toEqual({ kind: 'needs-you' })
    expect(originOfSection('ramu', 'topic')).toEqual({ kind: 'ramu', topicId: 'topic' })
    expect(originOfSection('ramu', null)).toEqual({ kind: 'ramu', topicId: null })
    expect(originOfSection('pulls', null)).toEqual({ kind: 'threads' })
  })
})

describe('adjacentItem', () => {
  const ids = ['a', 'b', 'c']
  it('moves from the item on screen and stops at either end', () => {
    expect(adjacentItem(ids, 'a', 1)).toBe('b')
    expect(adjacentItem(ids, 'c', 1)).toBe('c')
    expect(adjacentItem(ids, 'a', -1)).toBe('a')
  })
  it('starts at an end with nothing chosen', () => {
    expect(adjacentItem(ids, null, 1)).toBe('a')
    expect(adjacentItem(ids, null, -1)).toBe('c')
  })
  it('takes the item that moved into the place of one that was dealt with', () => {
    expect(adjacentItem(['a', 'c'], 'b', 1, 1)).toBe('c')
    expect(adjacentItem(['a', 'c'], 'b', -1, 1)).toBe('a')
    expect(adjacentItem(['a'], 'b', 1, 1)).toBe('a')
  })
  it('has nothing to move to in an empty list', () => {
    expect(adjacentItem([], 'a', 1)).toBeNull()
  })
})
