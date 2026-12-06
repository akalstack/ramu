import { describe, expect, it, vi } from 'vitest'
import type { RamuBridge } from '@ramu/shared/api'
import type { Task } from '@ramu/shared/types'
import {
  runningThreads,
  sendToRunningThread,
  threadInsertion,
  threadMessage,
  refuseFilesWithMention,
} from '../src/ramuMentions'
import { translate, type TranslationValues } from '../src/i18n'

const say = (text: string, values?: TranslationValues) => translate('en', text, values)

const task = (id: string, extra: Partial<Task> = {}) =>
  ({ id, projectId: 'p1', title: id, status: 'running', lastActiveAt: 0, ...extra }) as Task
const computers = [
  { id: 'local', name: 'MacBook', online: true },
  { id: 'mini', name: 'Mac mini', online: true },
  { id: 'vps', name: 'Server', online: false },
]
/** Records each call by host, as the desktop's `invokeOn` and the phone's `store.invoke` make them. */
const recorder = (answer: (method: string) => unknown = () => undefined) => {
  const calls: { host: string; method: string; args: unknown[] }[] = []
  const invokeOn = (async (host: string, method: string, ...args: unknown[]) => {
    calls.push({ host, method, args })
    return answer(method)
  }) as RamuBridge['invokeOn']
  return { calls, invokeOn }
}

describe('@ in Ramu’s message box', () => {
  it('lists every host’s running threads by job, project and host, never Ramu’s chat', () => {
    const threads = runningThreads(
      [
        {
          host: 'local',
          tasks: [
            task('chat', { kind: 'ramu-chat' }),
            task('Fix CI', { lastActiveAt: 1 }),
            task('Old', { status: 'ready-for-review' }),
          ],
          projects: [{ id: 'p1', name: 'ramu' }],
        },
        {
          host: 'mini',
          tasks: [task('Build iOS', { lastActiveAt: 5, status: 'needs-input' })],
          projects: [{ id: 'p1', name: 'mobile' }],
        },
      ],
      computers,
    )
    expect(threads).toEqual([
      {
        host: 'mini',
        hostName: 'Mac mini',
        taskId: 'Build iOS',
        title: 'Build iOS',
        projectName: 'mobile',
        online: true,
      },
      { host: 'local', hostName: 'MacBook', taskId: 'Fix CI', title: 'Fix CI', projectName: 'ramu', online: true },
    ])
  })

  it('finds the thread a message names and the text without the mention', () => {
    const thread = {
      host: 'mini',
      hostName: 'Mac mini',
      taskId: 't1',
      title: 'Build iOS',
      projectName: 'mobile',
      online: true,
    }
    expect(threadInsertion(thread)).toBe('@"Build iOS" ')
    expect(threadMessage('@"Build iOS" use the release scheme', [thread])).toEqual({
      thread,
      text: 'use the release scheme',
    })
    expect(threadMessage('use the release scheme', [thread])).toBeNull()
    expect(threadMessage('@"Build iOS" ', [thread])).toBeNull()
  })

  it('sends straight into a thread on a linked host, with no Ramu turn', async () => {
    const { calls, invokeOn } = recorder((method) =>
      method === 'agent.list'
        ? [
            { id: 'main-1', parentId: null },
            { id: 'helper', parentId: 'main-1' },
          ]
        : undefined,
    )
    const thread = {
      host: 'mini',
      hostName: 'Mac mini',
      taskId: 't1',
      title: 'Build iOS',
      projectName: 'mobile',
      online: true,
    }
    await sendToRunningThread(thread, 'use the release scheme', invokeOn, say)
    expect(calls).toEqual([
      { host: 'mini', method: 'agent.list', args: ['t1'] },
      { host: 'mini', method: 'agent.submit', args: ['main-1', 'use the release scheme', 'queue'] },
    ])
  })

  it('says a thread’s host is offline instead of queueing, in the app’s language', async () => {
    const invokeOn = vi.fn()
    const thread = { host: 'vps', hostName: 'Server', taskId: 't2', title: 'Deploy', projectName: 'api', online: false }
    await expect(sendToRunningThread(thread, 'go', invokeOn, say)).rejects.toThrow(
      'Server is offline, so the message was not sent.',
    )
    await expect(
      sendToRunningThread(thread, 'go', invokeOn, (text, values) => translate('id', text, values)),
    ).rejects.toThrow('Server sedang offline, jadi pesan tidak dikirim.')
    expect(invokeOn).not.toHaveBeenCalled()
  })

  it('asks to open a thread that has no agent yet instead of sending into nothing', async () => {
    const { calls, invokeOn } = recorder(() => [])
    const thread = { host: 'mini', hostName: 'Mac mini', taskId: 't3', title: 'New', projectName: '', online: true }
    await expect(sendToRunningThread(thread, 'go', invokeOn, say)).rejects.toThrow(
      'That thread has no agent yet. Open it to start one.',
    )
    expect(calls.map((call) => call.method)).toEqual(['agent.list'])
  })

  it('refuses a message with files before anything is sent, since they cannot reach another host', () => {
    expect(() => refuseFilesWithMention(1, say)).toThrow(/Files can’t go/)
    expect(() => refuseFilesWithMention(0, say)).not.toThrow()
  })

  it('names a thread whose title has quotes with single quotes, so the mention stays one unit', () => {
    const thread = {
      host: 'mini',
      hostName: 'Mac mini',
      taskId: 't3',
      title: 'say "hi"',
      projectName: '',
      online: true,
    }
    expect(threadInsertion(thread)).toBe(`@"say 'hi'" `)
    expect(threadMessage(`${threadInsertion(thread)}ship it`, [thread])).toEqual({ thread, text: 'ship it' })
  })
})
