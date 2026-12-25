import { describe, expect, it, vi } from 'vitest'
import type { Project, Task } from '@ramu/shared/types'

vi.mock('../src/i18n', () => ({ t: (text: string) => text }))
import { projectHosts, projectRows } from '../src/settings/projectList'
import { removeProject, removeProjectNotice } from '../src/workspace/removeProject'

const project = (id: string, change: Partial<Project> = {}): Project => ({
  id,
  name: id,
  root: `/code/${id}`,
  createdAt: 0,
  ...change,
})
const task = (id: string, projectId: string, change: Partial<Task> = {}) =>
  ({ id, projectId, status: 'idle', doneAt: null, title: id, ...change }) as unknown as Task

describe('Settings → Projects lists every host', () => {
  it('puts this window’s host first, keeps the rest in order, and leaves a rejected pairing out', () => {
    const hosts = projectHosts(
      [
        { id: 'studio', name: 'Studio', status: 'connected' },
        { id: 'old', name: 'Old box', status: 'rejected' },
        { id: 'local', name: 'MacBook', status: 'connected' },
        { id: 'away', name: 'Away', status: 'offline' },
      ],
      'local',
    )
    expect(hosts.map((host) => host.id)).toEqual(['local', 'studio', 'away'])
    expect(hosts[0]).toMatchObject({ current: true, readOnly: false })
  })

  it('lists a host that is not connected read only', () => {
    const [away, connecting] = projectHosts(
      [
        { id: 'away', name: 'Away', status: 'offline' },
        { id: 'slow', name: 'Slow', status: 'connecting' },
      ],
      'local',
    )
    expect(away).toMatchObject({ readOnly: true, current: false })
    expect(connecting!.readOnly).toBe(true)
  })
})

describe('a project’s row', () => {
  it('says where its folder is, its repositories and its open threads, in the host’s order', () => {
    const rows = projectRows(
      [project('web'), project('mono', { root: null })],
      [
        task('a', 'web'),
        task('b', 'web', { doneAt: 5 }),
        task('c', 'web', { status: 'archived' }),
        task('d', 'mono'),
        task('e', 'other'),
      ],
      {
        web: [{ name: 'web', root: '/code/web' }],
        mono: [
          { name: 'api', root: '/code/mono/api' },
          { name: 'app', root: '/code/mono/app' },
        ],
      },
    )
    expect(rows.map((row) => row.project.id)).toEqual(['web', 'mono'])
    expect(rows[0]).toMatchObject({ folder: '/code/web', repos: ['web'], openThreads: 1, missing: false })
    // A project made of repositories without a folder of its own stands for its first repository's.
    expect(rows[1]).toMatchObject({ folder: '/code/mono/api', repos: ['api', 'app'], openThreads: 1 })
  })

  it('marks a project whose folder is missing on its host', () => {
    const [row] = projectRows([project('drive', { reachable: false })], [])
    expect(row).toMatchObject({ missing: true, folder: '/code/drive', repos: [] })
  })

  it('reads an offline host’s last overview without repositories', () => {
    const [row] = projectRows([project('web')], [task('a', 'web')])
    expect(row).toMatchObject({ repos: [], openThreads: 1 })
  })
})

describe('removing a project', () => {
  it('says its threads and rules go while its folder, worktrees and branches stay', () => {
    const [goes, stays] = removeProjectNotice()
    expect(goes).toMatch(/threads, archived ones included, are deleted/)
    expect(goes).toMatch(/running agents and commands stop/)
    expect(goes).toMatch(/repository rules are deleted/)
    expect(stays).toMatch(/folder, worktrees and branches stay on the host/)
  })

  it('removes it with its threads on the host, then forgets only its threads', async () => {
    const calls: string[] = []
    const invoke = vi.fn(async (method: string, ...args: unknown[]) => {
      calls.push(`${method} ${JSON.stringify(args)}`)
    })
    const forgotten: string[] = []
    const store = {
      tasks: [task('a', 'web'), task('b', 'web', { status: 'archived' }), task('c', 'other')],
      refresh: vi.fn(async () => {
        calls.push('refresh')
      }),
      forgetTask: (id: string) => forgotten.push(id),
    }
    await removeProject(invoke as never, store, 'web')
    expect(calls).toEqual(['projects.remove ["web",{"deleteThreads":true}]', 'refresh'])
    expect(forgotten).toEqual(['a', 'b'])
  })

  it('keeps every thread when the host refuses', async () => {
    const forgotten: string[] = []
    const invoke = vi.fn(async () => {
      throw new Error('That host is not connected')
    })
    await expect(
      removeProject(
        invoke as never,
        { tasks: [task('a', 'web')], refresh: async () => {}, forgetTask: (id) => forgotten.push(id) },
        'web',
      ),
    ).rejects.toThrow('not connected')
    expect(forgotten).toEqual([])
  })
})
