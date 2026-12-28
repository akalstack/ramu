import { expect, it } from 'vitest'
import { folderCtx, folderCtxChat, isFolderCtx } from '../src/workspace/folderContext'
import { repositoryGroups, repositorySections } from '../src/workspace/repositoryGroups'

const repositories = ['web', 'api', 'Docs', 'tools', 'app'].map((name) => ({ id: name.toLowerCase(), name }))
const started = (projectId: string, lastActiveAt: number) => ({
  id: `${projectId}-${lastActiveAt}`,
  status: 'idle' as const,
  projectId,
  lastActiveAt,
  startedFrom: { groupId: 'g', taskId: 'chat', title: 'Chat' },
})
const repository = (id: string) => ({ kind: 'repository' as const, id })
const names = (groups: ReturnType<typeof repositoryGroups<(typeof repositories)[number]>>) => ({
  context: groups.context.map((place) => (place.kind === 'folder' ? place.path : place.repository.name)),
  others: groups.others.map(({ name }) => name),
})

it('puts Context first, the repository used last at its top, then the rest by name', () => {
  const folder = { kind: 'folder' as const, path: '/notes', ctx: folderCtx('chat', '/notes') }
  const groups = repositoryGroups('chat', [started('api', 1), started('tools', 2)], repositories, {
    items: [repository('web'), folder, repository('api')],
    removed: [],
  })
  // `tools` was only worked in, never added.
  expect(names(groups)).toEqual({ context: ['tools', 'api', 'web', '/notes'], others: ['app', 'Docs'] })
  expect(groups.latest).toBe('tools')
  expect(repositorySections(groups).map(({ title, repositories }) => [title, repositories.length])).toEqual([
    ['Context', 3],
    ['Other repositories', 2],
  ])
})

it('leaves out of Context what the person took out, though threads still work there', () => {
  const groups = repositoryGroups('chat', [started('api', 5)], repositories, { items: [], removed: ['api'] })
  expect(names(groups)).toEqual({ context: [], others: ['api', 'app', 'Docs', 'tools', 'web'] })
  // Nothing to tell apart, so no headings.
  expect(repositorySections(groups).map(({ title }) => title)).toEqual([null])
})

it('goes by the threads alone on a host that sends no Context, and skips a repository taken out of Ramu', () => {
  expect(
    names(repositoryGroups('chat', [started('api', 5), started('gone', 6)], repositories, undefined)).context,
  ).toEqual(['api'])
})

it('names a folder by its project and path, letter case included', () => {
  const ctx = folderCtx('chat', '/Users/me/Notes')
  expect(isFolderCtx(ctx) && folderCtxChat(ctx)).toBe('chat')
  expect(folderCtx('chat', '/Users/me/notes')).not.toBe(ctx)
  expect(folderCtx('other', '/Users/me/Notes')).not.toBe(ctx)
})
