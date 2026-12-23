import { expect, it } from 'vitest'
import { keepChats, type ChatTab } from '../src/workspace/keptChats'

const tab = (id: string) => ({ id, kind: 'agent', sessionId: id }) as ChatTab
const open = () => true
const visit = (threads: string[]) =>
  threads.reduce((kept, id) => keepChats(kept, id, [tab(id)], open), { chats: [], recent: [] } as ReturnType<
    typeof keepChats
  >)
const ids = (kept: ReturnType<typeof keepChats>) => kept.chats.map((chat) => chat.view.id)

it('keeps the last threads mounted in the places they were first drawn', () => {
  expect(ids(visit(['a', 'b', 'c', 'a']))).toEqual(['a', 'b', 'c'])
  // The fifth takes the room of the thread left longest ago.
  expect(ids(visit(['a', 'b', 'c', 'a', 'd', 'e']))).toEqual(['a', 'c', 'd', 'e'])
})

it('changes nothing while the same thread stays on screen', () => {
  const view = tab('a')
  const kept = keepChats({ chats: [], recent: [] }, 'a', [view], open)
  expect(keepChats(kept, 'a', [view], open)).toBe(kept)
})

it('drops a conversation that was closed, in this thread or another', () => {
  const kept = visit(['a', 'b'])
  expect(ids(keepChats(kept, 'b', [], open))).toEqual(['a'])
  expect(ids(keepChats(kept, 'b', [tab('b')], (chat) => chat.taskId !== 'a'))).toEqual(['b'])
})
