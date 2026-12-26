import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  asideName,
  deleteTree,
  finishRemovals,
  removalsSettled,
  removeWorktree,
} from '../src/workspace/worktreeRemoval'

let tmp: string
let repo: string
let root: string
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
const listed = () => git(repo, 'worktree', 'list').split('\n').length - 1
const worktree = (name: string, ...args: string[]) => {
  const path = join(root, 'project', name, 'app')
  git(repo, 'worktree', 'add', '-q', ...(args.length ? args : ['-b', name]), path)
  return path
}
const commit = (cwd: string) => git(cwd, 'commit', '-q', '--allow-empty', '-m', 'work')

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-removal-')))
  repo = join(tmp, 'repo')
  root = join(tmp, 'worktrees')
  mkdirSync(repo)
  mkdirSync(root)
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 'a@b.c')
  git(repo, 'config', 'user.name', 'X')
  git(repo, 'config', 'commit.gpgsign', 'false')
  writeFileSync(join(repo, '.gitignore'), 'cache/\n')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'init')
})
afterEach(async () => {
  await removalsSettled()
  rmSync(tmp, { recursive: true, force: true })
})

describe('removing a worktree', () => {
  it('removes a clean one with its ignored files and empty folders, keeps its branch, and can be repeated', async () => {
    const path = worktree('done')
    commit(path)
    mkdirSync(join(path, 'cache'))
    writeFileSync(join(path, 'cache', 'big'), 'x')
    await removeWorktree(repo, path, { roots: [root] })
    expect(existsSync(path)).toBe(false)
    expect(listed()).toBe(0)
    await removalsSettled()
    expect(readdirSync(root)).toEqual([])
    expect(git(repo, 'branch', '--list', 'done')).toContain('done')
    await removeWorktree(repo, path, { roots: [root] })
  })

  it.each([
    ['uncommitted changes', (path: string) => writeFileSync(join(path, 'a.txt'), 'two\n')],
    ['an untracked file', (path: string) => writeFileSync(join(path, 'new.txt'), 'new\n')],
    ['a deleted file', (path: string) => rmSync(join(path, 'a.txt'))],
  ])('leaves a checkout with %s as it is', async (_, change) => {
    const path = worktree('dirty')
    change(path)
    const before = git(path, 'status', '--porcelain')
    await expect(removeWorktree(repo, path, { roots: [root] })).rejects.toThrow('modified or untracked')
    expect(git(path, 'status', '--porcelain')).toBe(before)
    expect(listed()).toBe(1)
  })

  it('leaves a detached checkout whose commits no branch holds, and a locked one', async () => {
    const detached = worktree('detached', '--detach')
    commit(detached)
    await expect(removeWorktree(repo, detached, { roots: [root] })).rejects.toThrow('no branch holds')
    const locked = worktree('locked')
    git(repo, 'worktree', 'lock', locked)
    await expect(removeWorktree(repo, locked, { roots: [root], discardChanges: true })).rejects.toThrow()
    expect(existsSync(join(detached, 'a.txt')) && existsSync(join(locked, 'a.txt'))).toBe(true)
  })

  it('loses changes only when told to', async () => {
    const path = worktree('discard')
    writeFileSync(join(path, 'new.txt'), 'new\n')
    await removeWorktree(repo, path, { roots: [root], discardChanges: true })
    expect(existsSync(path)).toBe(false)
    expect(listed()).toBe(0)
  })

  it.skipIf(process.platform !== 'darwin')('stops an orphaned program kept in the removed worktree', async () => {
    const path = worktree('served')
    mkdirSync(join(path, 'cache'))
    symlinkSync('/bin/sleep', join(path, 'cache', 'sleep'))
    // The shell exits at once, so the program is left without its starter.
    const pid = Number(
      execFileSync('/bin/sh', ['-c', '"$0" 60 >/dev/null 2>&1 & echo $!', join(path, 'cache', 'sleep')], {
        encoding: 'utf8',
      }),
    )
    await removeWorktree(repo, path, { roots: [root] })
    expect(() => process.kill(pid, 0)).toThrow()
  })

  it('finishes a removal stopped after the move, before or after Git was told', async () => {
    const holding = join(root, '.ramu-removing')
    mkdirSync(holding)
    const registered = worktree('registered')
    renameSync(registered, join(holding, asideName('registered')))
    const forgotten = worktree('forgotten')
    renameSync(forgotten, join(holding, asideName('forgotten')))
    git(repo, 'worktree', 'remove', '--force', forgotten)
    const untouched = worktree('untouched')
    writeFileSync(join(untouched, 'new.txt'), 'new\n')
    await finishRemovals([root])
    await removalsSettled()
    expect(existsSync(holding)).toBe(false)
    expect(listed()).toBe(1)
    expect(existsSync(join(untouched, 'new.txt'))).toBe(true)
    // The branch is free to be checked out again.
    git(repo, 'worktree', 'add', '-q', registered, 'registered')
  })

  it.skipIf(process.platform !== 'darwin')(
    'waits longer after each failure, then leaves one it cannot delete',
    async () => {
      const stuck = join(root, '.ramu-removing', asideName('stuck'))
      mkdirSync(stuck, { recursive: true })
      writeFileSync(join(stuck, 'kept'), 'x')
      // The person's own lock on a file: neither `rm` nor making the folder writable gets past it.
      execFileSync('/usr/bin/chflags', ['uchg', join(stuck, 'kept')])
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        const minute = 60_000
        let now = Date.now()
        const pass = async (after: number) => {
          now += after
          await Promise.all([finishRemovals([root], now), finishRemovals([root], now)])
          await removalsSettled()
          return log.mock.calls.length
        }
        expect(await pass(0)).toBe(1)
        expect(await pass(9 * minute)).toBe(1)
        expect(await pass(minute)).toBe(2)
        expect(await pass(29 * minute)).toBe(2)
        expect(await pass(minute)).toBe(3)
        expect(await pass(90 * minute)).toBe(4)
        expect(await pass(270 * minute)).toBe(5)
        expect(await pass(7 * 24 * 60 * minute)).toBe(5)
        for (const [line, ...rest] of log.mock.calls) {
          expect(rest).toEqual([])
          expect(String(line)).toMatch(/^Could not delete the removed worktree stuck-[\w-]+ \(\w+\); .+\.$/)
        }
      } finally {
        log.mockRestore()
        execFileSync('/usr/bin/chflags', ['nouchg', join(stuck, 'kept')])
      }
    },
  )

  describe('what is left of a thread’s folder', () => {
    const exports = () => join(tmp, 'data', 'skills', 'export')
    const skillLink = (folder: string, agent: string, target = join(exports(), 'global', 'skills', 'ramu-review')) => {
      const dir = join(folder, agent, 'skills')
      mkdirSync(dir, { recursive: true })
      symlinkSync(target, join(dir, 'ramu-review'))
      return dir
    }

    it('goes with the worktree when only Ramu’s skill links are in it', async () => {
      const path = worktree('linked')
      const folder = join(root, 'project', 'linked')
      skillLink(folder, '.gemini')
      skillLink(folder, '.cursor')
      await removeWorktree(repo, path, { roots: [root], skillExports: exports() })
      expect(existsSync(folder)).toBe(false)
    })

    it('goes later when an earlier version left it, whether or not the skill is still there', async () => {
      const old = join(root, 'project', 'old')
      skillLink(old, '.gemini')
      const later = Date.now() + 2 * 60 * 60_000
      await finishRemovals([root], Date.now(), '', exports())
      expect(existsSync(old)).toBe(true)
      await finishRemovals([root], later, '', exports())
      expect(existsSync(old)).toBe(false)
    })

    it('stays with a file, a link of the person’s or a link of another copy of Ramu', async () => {
      const kept = ['file', 'own-link', 'other-copy', 'in-gemini'].map((name) => join(root, 'project', name))
      const links = [
        skillLink(kept[0]!, '.gemini'),
        skillLink(kept[1]!, '.gemini', join(tmp, 'my-skills', 'ramu-review')),
        skillLink(kept[2]!, '.gemini', join(tmp, 'other-data', 'skills', 'export', 'ramu-review')),
        skillLink(kept[3]!, '.gemini'),
      ]
      writeFileSync(join(kept[0]!, 'notes.md'), 'notes')
      writeFileSync(join(kept[3]!, '.gemini', 'settings.json'), '{}')
      await finishRemovals([root], Date.now() + 2 * 60 * 60_000, '', exports())
      for (const dir of links) expect(readdirSync(dir)).toEqual(['ramu-review'])
    })
  })

  it('deletes an untagged aside only when all that is left is the file earlier versions could not delete', async () => {
    const holding = join(root, '.ramu-removing')
    const uuid = '0f8fad5b-d9cb-469f-a165-70867728950e'
    const asar = (name: string) => {
      const dir = join(holding, name, 'node_modules/electron/dist/Electron.app/Contents/Resources')
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'default_app.asar'), 'asar')
      return join(holding, name)
    }
    const stuck = asar(`ramu-${uuid}`)
    const withFile = asar(`more-${uuid}`)
    writeFileSync(join(withFile, 'new.txt'), 'work')
    const elsewhere = join(holding, `plain-${uuid}`)
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'default_app.asar'), 'not in an Electron')
    const empty = join(holding, `moving-${uuid}`)
    mkdirSync(empty)
    const other = asar(asideName('theirs', '/other/copy'))
    await finishRemovals([root], Date.now(), '/this/copy')
    await removalsSettled()
    expect(existsSync(stuck)).toBe(false)
    for (const path of [withFile, elsewhere, empty, other]) expect(existsSync(path)).toBe(true)
  })

  it('drops only empty folders, and only once they are old', async () => {
    const old = join(root, 'project', 'old')
    const fresh = join(root, 'other', 'fresh')
    const full = join(root, 'full', 'thread')
    for (const dir of [old, fresh, full]) mkdirSync(dir, { recursive: true })
    writeFileSync(join(full, 'note'), 'x')
    const past = new Date(Date.now() - 2 * 3_600_000)
    for (const dir of [old, full]) utimesSync(dir, past, past)
    await finishRemovals([root])
    expect(existsSync(old)).toBe(false)
    expect(existsSync(fresh)).toBe(true)
    expect(existsSync(join(full, 'note'))).toBe(true)
  })
})

describe('deleteTree', () => {
  it.skipIf(process.platform === 'win32')('deletes files in folders kept read-only', async () => {
    const dir = join(tmp, 'modules', 'cache')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'go.mod'), 'x')
    chmodSync(dir, 0o555)
    await deleteTree(join(tmp, 'modules'))
    expect(existsSync(join(tmp, 'modules'))).toBe(false)
  })

  it('deletes nested folders including an .asar file, and a path already gone', async () => {
    const dir = join(tmp, 'electron', 'Resources')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'default_app.asar'), 'x')
    await deleteTree(join(tmp, 'electron'))
    expect(existsSync(join(tmp, 'electron'))).toBe(false)
    await expect(deleteTree(join(tmp, 'electron'))).resolves.toBeUndefined()
  })
})
