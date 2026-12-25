import { expect, it } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type Task } from '@ramu/shared/types'
import { chatWork } from '../src/work/chatWork'

const thread = (id: string, own: object = {}) =>
  ({ id, projectId: 'p', title: id, status: 'idle', createdAt: 1, lastActiveAt: 1, ...own }) as unknown as Task
const chat = (id: string, own: object = {}) =>
  thread(id, { projectId: NO_PROJECT, channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true }, ...own })
const from = (taskId: string) => ({ startedFrom: { groupId: 'g', taskId, title: taskId } })

it('gives a chat the threads it started, those they started and those on linked hosts, each with its host', () => {
  const work = chatWork([
    [
      'mac',
      [
        chat('plan', { startedElsewhere: ['far'] }),
        thread('fix', from('plan')),
        thread('deep', from('fix')),
        thread('own'),
      ],
    ],
    ['mini', [thread('far', { startedFrom: { groupId: 'g', taskId: 'plan', title: 'plan', host: 'mac' } })]],
  ])
  const placed = work.of('mac', 'plan').map(({ host, task }) => `${host}:${task.id}`)
  expect(placed.sort()).toEqual(['mac:deep', 'mac:fix', 'mini:far'])
  expect(work.chatOf('mini', 'far')).toMatchObject({ host: 'mac', task: { id: 'plan' } })
  // One the person started stays theirs, and a chat belongs to none.
  expect(work.chatOf('mac', 'own')).toBeNull()
  expect(work.chatOf('mac', 'plan')).toBeNull()
})

it('keeps chats and threads of the same id on two hosts apart, and leaves archived threads out', () => {
  const work = chatWork([
    ['mac', [chat('plan'), thread('fix', from('plan')), thread('old', { ...from('plan'), status: 'archived' })]],
    ['mini', [chat('plan'), thread('fix')]],
  ])
  expect(work.of('mac', 'plan').map(({ task }) => task.id)).toEqual(['fix'])
  expect(work.of('mini', 'plan')).toEqual([])
  expect(work.chatOf('mini', 'fix')).toBeNull()
  expect(work.chatOf('mac', 'old')).toBeNull()
})
