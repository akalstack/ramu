import { expect, it } from 'vitest'
import {
  explorerKey,
  fileSource,
  sortEntries,
  searchExplorerFiles,
  projectExplorerContext,
  projectWorkspaces,
} from '../src/workspace/explorer'
it('qualifies identity by host, checkout, repository and path without delimiter collisions', () => {
  expect(explorerKey('a', 'project:p', 'r', 'x')).not.toBe(explorerKey('b', 'project:p', 'r', 'x'))
  expect(explorerKey('a', 'worktree:w', 'r', 'x')).not.toBe(explorerKey('a', 'project:p', 'r', 'x'))
  expect(() => projectExplorerContext('a', 'b:p')).toThrow(/another host/)
  expect(projectExplorerContext('a', 'a:p')).toBe('project:p')
})
it('sorts folders first, then by path', () => {
  expect(
    sortEntries([
      { name: 'z', path: 'z', kind: 'file' },
      { name: 'b', path: 'b', kind: 'dir' },
      { name: 'a', path: 'a', kind: 'file' },
    ]).map((entry) => entry.path),
  ).toEqual(['b', 'a', 'z'])
})

it('selects existing workspaces only from the owning host and exact project catalog', () => {
  const rows = [
    { id: 'w', projectId: 'p', name: 'Login', createdAt: 1 },
    { id: 'other', projectId: 'different', name: 'Login', createdAt: 1 },
  ]
  expect(projectWorkspaces('host', 'host:p', rows)).toEqual([rows[0]])
  expect(projectWorkspaces('host', 'host:gone', rows)).toEqual([])
  // Another host's project joins nothing here rather than failing the screen holding it.
  expect(projectWorkspaces('other-host', 'host:p', rows)).toEqual([])
})

it('finds only strict relative ancestors and rejects escape or excessive-depth deep links', async () => {
  const { explorerAncestors } = await import('../src/workspace/explorer')
  expect(explorerAncestors('src/components/View.tsx')).toEqual(['', 'src', 'src/components'])
  expect(explorerAncestors('README.md')).toEqual([''])
  for (const path of [
    '',
    '/etc/passwd',
    'C:/file',
    '../file',
    'a/../file',
    'a//file',
    'a\\file',
    'a\0file',
    `${'a/'.repeat(81)}file`,
  ])
    expect(explorerAncestors(path)).toEqual([])
})

it('searches paths case-insensitively, keeps same-named files in different repositories and bounds results', () => {
  const files = [
    { repoId: 'a', path: 'src/Index.ts' },
    { repoId: 'b', path: 'src/index.ts' },
    { repoId: 'a', path: 'README.md' },
  ]
  expect(searchExplorerFiles(files, ' INDEX ')).toEqual([files[0], files[1]])
  expect(searchExplorerFiles(files, '   ')).toEqual([])
  expect(searchExplorerFiles(files, 'missing')).toEqual([])
  expect(searchExplorerFiles(files, 'src', 1)).toEqual([files[0]])
})

it("keeps an open file's text across a chat folder's rename, but reads it again from another checkout", () => {
  const chat = { taskId: 't', repoId: 'general', folderOnly: true }
  expect(fileSource({ ...chat, cwd: '/Ramu/New chat' })).toBe(fileSource({ ...chat, cwd: '/Ramu/Plan the trip' }))
  const repo = { taskId: 't', repoId: 'r' }
  expect(fileSource({ ...repo, cwd: '/repo' })).not.toBe(fileSource({ ...repo, cwd: '/worktrees/repo-2' }))
})
