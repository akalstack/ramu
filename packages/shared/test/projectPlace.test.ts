import { describe, expect, it } from 'vitest'
import { indonesian } from '../src/locales/id'
import { NO_PROJECT } from '../src/types/workspace'
import {
  ownFolderNotice,
  placeParts,
  projectNamesHost,
  projectRepositories,
  type OwnFolder,
} from '../src/workspace/projectPlace'

describe('what a conversation says about where it works', () => {
  it('names a thread’s folder, host and branch, whatever hosts there are', () => {
    for (const hosts of [0, 1, 3]) expect(placeParts(false, hosts)).toEqual(['folder', 'host', 'branch'])
  })

  it('names nothing for a project on the only host, and its host among several', () => {
    expect(placeParts(true, 1)).toEqual([])
    expect(placeParts(true, 2)).toEqual(['host'])
  })

  it('names a project’s only host while it cannot be reached, since work waits on it', () => {
    expect(projectNamesHost(1)).toBe(false)
    expect(projectNamesHost(1, false)).toBe(true)
    expect(projectNamesHost(2)).toBe(true)
  })
})

describe('a project’s folder that needs the person', () => {
  it('is said with its path, in both languages, and only then', () => {
    const at = (state: OwnFolder['state'], path: string | null = '/Volumes/Work/Ramu/Garden') =>
      ownFolderNotice({ path, state })
    expect(at('ready')).toBeNull()
    expect(at('unmade')).toBeNull()
    expect(at('unmade', null)).toBeNull()
    // An older host cannot say.
    expect(ownFolderNotice(undefined)).toBeNull()
    for (const [state, words] of [
      ['missing', /not where it was/],
      ['away', /not connected/],
    ] as const) {
      const notice = at(state)!
      expect(notice.text).toMatch(words)
      expect(notice.values[0]).toBe('/Volumes/Work/Ramu/Garden')
      expect(indonesian[notice.text]).toContain('{0}')
    }
  })
})

it('lists the repositories a project’s threads have used, the last worked in first, each once', () => {
  const thread = (id: string, projectId: string, lastActiveAt: number, startedFrom = { taskId: 'chat' }) =>
    ({ id, projectId, lastActiveAt, startedFrom, status: 'idle' }) as never
  const projects = [{ id: 'app' }, { id: 'site' }, { id: 'unused' }]
  expect(
    projectRepositories(
      'chat',
      [
        thread('a', 'app', 1),
        thread('b', 'site', 3),
        thread('c', 'app', 2),
        thread('d', NO_PROJECT, 9),
        thread('e', 'removed', 8),
        thread('f', 'unused', 7, { taskId: 'another' }),
      ],
      projects,
    ).map((project) => project.id),
  ).toEqual(['site', 'app'])
})
