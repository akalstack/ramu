import { describe, expect, it } from 'vitest'
import { NO_PROJECT, type RepositoryBinding } from '../src/types'
import { folderName, terminalPlaceName, terminalPlaces } from '../src/workspace/terminalPlaces'

const repository = (id: string, name: string, extra = {}) => ({ id, name, root: `/code/${id}`, ...extra })
const thread = (id: string, projectId: string, lastActiveAt: number) => ({
  id,
  projectId,
  lastActiveAt,
  status: 'idle' as const,
  reportsTo: 'chat',
})
const binding = (repoId: string, extra: Partial<RepositoryBinding> = {}): RepositoryBinding => ({
  taskId: 't',
  repoId,
  repoName: repoId.toUpperCase(),
  cwd: `/wt/${repoId}`,
  mode: 'worktree',
  taskBranch: null,
  baseRef: null,
  setupState: 'ready',
  setupError: null,
  ...extra,
})

const chat = { taskId: 'chat', conversation: true, tasks: [], projects: [], bindings: [] }

describe('where a project opens a terminal', () => {
  it('has only its own folder when the host has no repository', () => {
    expect(terminalPlaces({ ...chat, projects: [repository(NO_PROJECT, 'No project')] })).toEqual([
      { key: 'own', name: 'Project folder', own: true, view: {} },
    ])
  })

  it('leads with its own folder, then the repositories its threads work in, then the rest by name', () => {
    const places = terminalPlaces({
      ...chat,
      tasks: [thread('a', 'web', 1), thread('b', 'api', 2), thread('c', NO_PROJECT, 3)],
      projects: [
        repository('docs', 'Docs'),
        repository('app', 'App'),
        repository('web', 'Web'),
        repository('api', 'Z'),
      ],
      bindings: [binding('general', { cwd: '/home/Ramu/Trip', mode: 'current' })],
    })
    expect(places.map((place) => place.key)).toEqual(['own', 'api', 'web', 'app', 'docs'])
    expect(places[0]!.path).toBe('/home/Ramu/Trip')
    expect(places[1]).toEqual({
      key: 'api',
      name: 'Z',
      group: 'Context',
      path: '/code/api',
      view: { taskId: 'project:api', title: 'Z' },
    })
  })

  it('marks a repository whose folder is gone', () => {
    const places = terminalPlaces({ ...chat, projects: [repository('web', 'Web', { reachable: false as const })] })
    expect(places[1]!.missing).toBe(true)
  })
})

describe('where a thread opens a terminal', () => {
  const task = { taskId: 't', conversation: false, tasks: [], projects: [repository('web', 'Web')] }

  it('offers one place, its worktree itself, when it has one repository', () => {
    expect(terminalPlaces({ ...task, bindings: [binding('web')] })).toEqual([
      { key: 'own', name: 'Worktree', own: true, path: '/wt/web', view: { repoId: 'web' } },
    ])
  })

  it('lists each ready repository after the worktree when it has several', () => {
    const places = terminalPlaces({
      ...task,
      bindings: [binding('web'), binding('api'), binding('late', { setupState: 'pending' })],
    })
    expect(places.map((place) => place.key)).toEqual(['own', 'web', 'api'])
    expect(places[2]!.view).toEqual({ repoId: 'api' })
  })
})

describe('a terminal tab', () => {
  it('names the place only when it is not the default', () => {
    const several = [binding('web'), binding('api')]
    expect(terminalPlaceName({}, several)).toBeUndefined()
    expect(terminalPlaceName({ repoId: 'web' }, [binding('web')])).toBeUndefined()
    expect(terminalPlaceName({ repoId: 'api' }, several)).toBe('API')
    expect(terminalPlaceName({ taskId: 'project:web', title: 'Web' }, [])).toBe('Web')
  })
})

describe('a folder in the file views', () => {
  it('calls a conversation’s own folder the Project folder and a thread’s the Thread folder', () => {
    const own = { repoId: 'general', repoName: 'Thread files' }
    expect(folderName(own, true)).toEqual({ name: 'Project folder', own: true })
    expect(folderName(own, false)).toEqual({ name: 'Thread folder', own: true })
    expect(folderName({ repoId: 'web', repoName: 'Web' }, true)).toEqual({ name: 'Web', own: false })
  })
})
