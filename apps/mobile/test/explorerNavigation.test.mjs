import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  explorerCrumbs,
  explorerFolderKey,
  explorerFolderOf,
  explorerParent,
  readExplorerNavigation,
  rememberExplorerNavigation,
  restoreExplorerFolder,
  withOffset,
} from '../src/runtime/explorerNavigation.ts'

const navigation = (folder, offsets = {}) => ({ folder, offsets })

test('restores the open folder and its scroll offsets only for the exact host and checkout, without file contents', () => {
  const folder = { repoId: 'r', path: 'src/app' }
  const offsets = { [explorerFolderKey(folder)]: 420, '': 80 }
  const drafts = rememberExplorerNavigation(
    { request: 'Keep this draft' },
    'a',
    'worktree:w',
    navigation(folder, offsets),
    1,
  )
  assert.deepEqual(readExplorerNavigation(drafts, 'a', 'worktree:w'), { folder, offsets, at: 1 })
  assert.equal(readExplorerNavigation(drafts, 'b', 'worktree:w').folder, null)
  assert.equal(readExplorerNavigation(drafts, 'a', 'project:w').folder, null)
  assert.equal(drafts.request, 'Keep this draft')
  assert.deepEqual(Object.keys(JSON.parse(Object.values(drafts).find((value) => value.startsWith('{')))).sort(), [
    'at',
    'folder',
    'offsets',
  ])
})

test('an older saved tree still loads, landing at the top', () => {
  const drafts = rememberExplorerNavigation({}, 'a', 'p', navigation(null), 1)
  const key = Object.keys(drafts)[0]
  const old = { [key]: JSON.stringify({ expanded: ['r:src', 'r:src/app'], offset: 900, at: 5 }) }
  assert.deepEqual(readExplorerNavigation(old, 'a', 'p'), { folder: null, offsets: {}, at: 5 })
  // It still counts toward the newest scopes kept, so remembering another checkout does not drop it first.
  assert.ok(Object.keys(rememberExplorerNavigation(old, 'a', 'q', navigation(null), 6)).includes(key))
})

test('bounds old scopes, folder offsets and scroll positions while preserving unrelated drafts', () => {
  let drafts = { request: 'Draft', 'a:new:p': 'Another draft' }
  const offsets = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`folder-${i}`, 20_000_000]))
  for (let n = 0; n < 30; n++)
    drafts = rememberExplorerNavigation(
      drafts,
      'a',
      `project:${n}`,
      navigation({ repoId: 'r', path: 'src' }, offsets),
      n,
    )
  assert.equal(Object.keys(drafts).length, 14)
  assert.equal(readExplorerNavigation(drafts, 'a', 'project:0').folder, null)
  const kept = readExplorerNavigation(drafts, 'a', 'project:29').offsets
  assert.equal(Object.keys(kept).length, 80)
  // The folders visited most recently are the ones kept.
  assert.ok('folder-149' in kept && !('folder-0' in kept))
  assert.equal(kept['folder-149'], 10_000_000)
  assert.equal(drafts.request, 'Draft')
})

test('ignores corrupt metadata, escaping folders and nonfinite scroll positions', () => {
  const key = Object.keys(rememberExplorerNavigation({}, 'a', 'p', navigation(null), 1))[0]
  const read = (value) => readExplorerNavigation({ [key]: JSON.stringify(value) }, 'a', 'p')
  assert.equal(read({ folder: { repoId: 'r', path: '../etc' }, offsets: {}, at: 1 }).folder, null)
  assert.equal(read({ folder: { repoId: 'r', path: '/etc' }, offsets: {}, at: 1 }).folder, null)
  assert.equal(read({ folder: { repoId: '', path: '' }, offsets: {}, at: 1 }).folder, null)
  assert.deepEqual(read({ folder: { repoId: 'r', path: '' }, offsets: { a: -10, b: 'x' }, at: 1 }), {
    folder: { repoId: 'r', path: '' },
    offsets: { a: 0 },
    at: 1,
  })
  assert.equal(readExplorerNavigation({ [key]: '{broken' }, 'a', 'p').folder, null)
  const drafts = rememberExplorerNavigation({}, 'a', 'p', navigation(null), 1)
  assert.deepEqual(rememberExplorerNavigation(drafts, 'a', 'p', navigation(null), Infinity), drafts)
})

test('a scroll offset is kept as the latest and clamped', () => {
  const next = withOffset({ a: 1, b: 2 }, 'a', -5)
  assert.deepEqual(Object.entries(next), [
    ['b', 2],
    ['a', 0],
  ])
  assert.equal(withOffset({}, 'a', Number.NaN).a, 0)
})

test('reopens the remembered folder while its repository is bound, else the top', () => {
  const saved = { repoId: 'r', path: 'src' }
  assert.deepEqual(restoreExplorerFolder(saved, ['r', 's']), saved)
  assert.equal(restoreExplorerFolder(saved, ['s', 't']), null)
  assert.deepEqual(restoreExplorerFolder(saved, ['s']), { repoId: 's', path: '' })
  assert.deepEqual(restoreExplorerFolder(null, ['s']), { repoId: 's', path: '' })
  assert.equal(restoreExplorerFolder(null, []), null)
})

test('up goes to the parent folder, then the repository list when there are several, and stops at the top', () => {
  assert.deepEqual(explorerParent({ repoId: 'r', path: 'src/app' }, false), { repoId: 'r', path: 'src' })
  assert.deepEqual(explorerParent({ repoId: 'r', path: 'src' }, false), { repoId: 'r', path: '' })
  assert.equal(explorerParent({ repoId: 'r', path: '' }, false), undefined)
  assert.equal(explorerParent({ repoId: 'r', path: '' }, true), null)
  assert.equal(explorerParent(null, true), undefined)
})

test('a file shows in the folder holding it; a folder opens itself', () => {
  assert.deepEqual(explorerFolderOf('r', 'src/app/a.ts', 'file'), { repoId: 'r', path: 'src/app' })
  assert.deepEqual(explorerFolderOf('r', 'a.ts', 'file'), { repoId: 'r', path: '' })
  assert.deepEqual(explorerFolderOf('r', 'src/app', 'dir'), { repoId: 'r', path: 'src/app' })
})

test('crumbs run from the top down to the open folder', () => {
  const names = { repoName: 'web', topName: 'Repositories', multiRoot: false }
  assert.deepEqual(explorerCrumbs({ repoId: 'r', path: 'src/app' }, names), [
    { folder: { repoId: 'r', path: '' }, name: 'web' },
    { folder: { repoId: 'r', path: 'src' }, name: 'src' },
    { folder: { repoId: 'r', path: 'src/app' }, name: 'app' },
  ])
  assert.deepEqual(explorerCrumbs({ repoId: 'r', path: '' }, { ...names, multiRoot: true }), [
    { folder: null, name: 'Repositories' },
    { folder: { repoId: 'r', path: '' }, name: 'web' },
  ])
  assert.deepEqual(explorerCrumbs(null, { ...names, multiRoot: true }), [{ folder: null, name: 'Repositories' }])
})

test('folder keys never collide across repositories, paths and the top', () => {
  const keys = [
    explorerFolderKey(null),
    explorerFolderKey({ repoId: 'a', path: '' }),
    explorerFolderKey({ repoId: 'a:b', path: '' }),
    explorerFolderKey({ repoId: 'a', path: 'b' }),
  ]
  assert.equal(new Set(keys).size, keys.length)
})
