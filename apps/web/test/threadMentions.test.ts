import { describe, expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import {
  mentionProjects,
  projectMessage,
  runningThreads,
  sendToRunningThread,
  startInProject,
  threadInsertion,
  threadMessage,
} from '../src/ramu/threadMentions'

vi.mock('../src/i18n', () => ({
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))

const task = (id: string, extra: Partial<Task> = {}) =>
  ({ id, projectId: 'p1', title: id, status: 'running', lastActiveAt: 0, ...extra }) as Task
const computers = [
  { id: 'local', name: 'MacBook', status: 'connected' as const },
  { id: 'mini', name: 'Mac mini', status: 'connected' as const },
  { id: 'vps', name: 'Server', status: 'offline' as const },
]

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
    const calls: { host: string; method: string; args: unknown[] }[] = []
    const invokeOn = (host: string) =>
      (async (method: string, ...args: unknown[]) => {
        calls.push({ host, method, args })
        if (method === 'agent.list')
          return [
            { id: 'main-1', parentId: null },
            { id: 'helper', parentId: 'main-1' },
          ]
        return undefined
      }) as never
    const thread = {
      host: 'mini',
      hostName: 'Mac mini',
      taskId: 't1',
      title: 'Build iOS',
      projectName: 'mobile',
      online: true,
    }
    await sendToRunningThread(thread, 'use the release scheme', invokeOn)
    expect(calls).toEqual([
      { host: 'mini', method: 'agent.list', args: ['t1'] },
      { host: 'mini', method: 'agent.submit', args: ['main-1', 'use the release scheme', 'queue'] },
    ])
  })

  it('says a thread’s host is offline instead of queueing', async () => {
    const invokeOn = vi.fn()
    const thread = { host: 'vps', hostName: 'Server', taskId: 't2', title: 'Deploy', projectName: 'api', online: false }
    await expect(sendToRunningThread(thread, 'go', invokeOn)).rejects.toThrow(
      'Server is offline, so the message was not sent.',
    )
    expect(invokeOn).not.toHaveBeenCalled()
  })

  it('lists every host’s projects and starts a thread in the named one on its own host, with no Ramu turn', async () => {
    const projects = mentionProjects(
      [
        { host: 'mini', projects: [{ id: 'p2', name: 'web' }] },
        { host: 'local', projects: [{ id: 'p1', name: 'api' }] },
      ],
      computers,
    )
    expect(projects.map((entry) => `${entry.name}@${entry.hostName}`)).toEqual(['api@MacBook', 'web@Mac mini'])
    const web = projects[1]!
    const named = projectMessage('@"web" add a dark mode toggle', [web])
    expect(named).toEqual({ project: web, text: 'add a dark mode toggle' })
    expect(projectMessage('@"web" ', [web])).toBeNull()
    const calls: { host: string; method: string; args: unknown[] }[] = []
    const invokeOn = (host: string) =>
      (async (method: string, ...args: unknown[]) => {
        calls.push({ host, method, args })
      }) as never
    await startInProject(web, named!.text, invokeOn)
    expect(calls).toEqual([{ host: 'mini', method: 'ramuChat.startThread', args: ['p2', 'add a dark mode toggle'] }])
    await expect(startInProject({ ...web, online: false }, 'go', invokeOn)).rejects.toThrow(
      'Mac mini is offline, so the thread was not started.',
    )
    // From a topic's tab, a project on the topic's host starts in the topic; one elsewhere starts from its main chat.
    calls.length = 0
    await startInProject(web, 'refunds', invokeOn, { host: 'mini', topicId: 'billing' })
    await startInProject(web, 'refunds', invokeOn, { host: 'local', topicId: 'billing' })
    expect(calls.map((call) => call.args)).toEqual([
      ['p2', 'refunds', 'billing'],
      ['p2', 'refunds'],
    ])
  })
})
