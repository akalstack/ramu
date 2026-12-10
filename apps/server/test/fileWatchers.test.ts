import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, it, vi } from 'vitest'

// These tests rely on the OS file-watch service, which can drop events when many test workers run at once.
const watched = (name: string, fn: () => unknown) => it(name, { retry: 2 }, fn)
import { FileWatchers, generated, gitDirChange } from '../src/ipc/watchers'

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const close of cleanup.splice(0).reverse()) close()
})
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'ramu-file-watch-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  const send = vi.fn()
  const watchers = new FileWatchers(send)
  cleanup.push(() => watchers.close())
  return { root, send, watchers }
}
const changes = (send: ReturnType<typeof vi.fn>) => send.mock.calls.filter(([channel]) => channel === 'fs:changed')
const gitStates = (send: ReturnType<typeof vi.fn>) => send.mock.calls.filter(([channel]) => channel === 'git:state')
const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })
function repository(root: string) {
  sh(root, 'init', '-q', '-b', 'main')
  sh(root, 'config', 'user.email', 'test@example.com')
  sh(root, 'config', 'user.name', 'Test')
  sh(root, 'commit', '-q', '--allow-empty', '-m', 'init')
}

watched('shares one watcher between tasks and closes it only after the last lease is released', async () => {
  const { root, send, watchers } = fixture()
  watchers.ensure(root, 'a')
  watchers.ensure(root, 'b')
  watchers.ensure(root, 'b')
  expect(watchers.size).toBe(1)
  watchers.release('a')
  expect(watchers.size).toBe(1)
  // A watcher can still be registering with the OS when the first write lands, so keep writing until it is seen.
  let writes = 0
  await vi.waitFor(
    () => {
      writeFileSync(join(root, 'one.txt'), String(writes++))
      expect(changes(send).map(([, p]) => p)).toContainEqual({ cwd: root, path: 'one.txt' })
    },
    { timeout: 5000, interval: 100 },
  )
  watchers.release('b')
  expect(watchers.size).toBe(0)
})

watched('stops reporting and drops pending notifications once released, and can be leased again', async () => {
  const { root, send, watchers } = fixture()
  watchers.ensure(root, 'a')
  writeFileSync(join(root, 'late.txt'), '1')
  await new Promise((resolve) => setTimeout(resolve, 20))
  watchers.release('a')
  writeFileSync(join(root, 'after.txt'), '2')
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(changes(send)).toHaveLength(0)
  watchers.ensure(root, 'a')
  expect(watchers.size).toBe(1)
  writeFileSync(join(root, 'again.txt'), '3')
  await vi.waitFor(() => expect(changes(send).map(([, p]) => p.path)).toContain('again.txt'), { timeout: 5000 })
})

watched('ignores releasing an unknown task and closes every watcher on shutdown', () => {
  const { root, watchers } = fixture()
  watchers.ensure(root, 'a')
  watchers.release('missing')
  expect(watchers.size).toBe(1)
  watchers.close()
  expect(watchers.size).toBe(0)
})

it('does not report changes inside folders tools fill, such as an install or a build', () => {
  expect(generated('node_modules/react/index.js')).toBe(true)
  expect(generated('apps/web/dist/app.js')).toBe(true)
  expect(generated('crates/core/target/debug/core')).toBe(true)
  expect(generated('src/build/script.ts')).toBe(false)
  expect(generated('src/index.ts')).toBe(false)
})

it('reads the index as a working-tree change and HEAD, refs and upstream config as ref changes', () => {
  expect(gitDirChange('index')).toBe('tree')
  for (const path of [
    'HEAD',
    'packed-refs',
    'FETCH_HEAD',
    'config',
    'refs/heads/main',
    'refs/stash',
    'worktrees/a/HEAD',
  ])
    expect(gitDirChange(path)).toBe('refs')
  for (const path of ['objects/ab/cdef', 'logs/HEAD', 'index.lock', 'worktrees/a/index'])
    expect(gitDirChange(path)).toBeNull()
})

watched('announces branch and ref changes in the Git state without telling clients of each ref file', async () => {
  const { root, send, watchers } = fixture()
  repository(root)
  watchers.ensure(root, 'a')
  let branch = 0
  await vi.waitFor(
    () => {
      sh(root, 'branch', `feature-${branch++}`)
      expect(gitStates(send).map(([, p]) => p)).toContainEqual(
        expect.objectContaining({ cwd: root, parts: expect.arrayContaining(['branches', 'stashes']) }),
      )
    },
    { timeout: 5000, interval: 300 },
  )
  expect(changes(send).map(([, p]) => p.path)).not.toContainEqual(expect.stringMatching(/^\.git\/refs\//))
})

watched("follows a linked worktree's own HEAD and index and the repository's shared refs", async () => {
  const { root, send, watchers } = fixture()
  repository(root)
  const linked = join(realpathSync(root), '..', `${realpathSync(root).split('/').pop()}-linked`)
  cleanup.push(() => rmSync(linked, { recursive: true, force: true }))
  sh(root, 'worktree', 'add', '-q', '-b', 'linked', linked)
  watchers.ensure(linked, 'a')
  const forLinked = () => gitStates(send).filter(([, p]) => p.cwd === linked)
  let branch = 0
  // A branch made in the main checkout lands in the shared refs, outside the linked checkout.
  await vi.waitFor(
    () => {
      sh(root, 'branch', `shared-${branch++}`)
      expect(forLinked().some(([, p]) => p.parts.includes('branches'))).toBe(true)
    },
    { timeout: 5000, interval: 300 },
  )
  // Staging in the linked checkout writes its own index, in its Git directory under the main one.
  writeFileSync(join(linked, 'staged.txt'), 'x')
  await vi.waitFor(
    () => {
      sh(linked, 'add', 'staged.txt')
      expect(changes(send).map(([, p]) => p)).toContainEqual({ cwd: linked, path: '.git/index' })
    },
    { timeout: 5000, interval: 300 },
  )
})
