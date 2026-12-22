import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// A nearly full disk, when Ramu frees the most by itself.
vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof import('node:fs/promises')>()),
  statfs: async () => ({ bavail: 1000, bsize: 4096, blocks: 500_000_000 }),
}))
import { NO_PROJECT } from '@ramu/shared/types'
import { StorageService } from '../src/background/storage'
import { ChoreTrash } from '../src/background/choreTrash'
import { openDb } from '../src/db'
import { asideName, removalsSettled } from '../src/workspace/worktreeRemoval'
import { Workspace } from '../src/workspace/workspace'

// Two copies of Ramu with data folders and databases of their own, sharing one folder for worktrees and scratchpads,
// as `~/.ramu` is shared by the installed Ramu and a development build.

let dir: string, worktrees: string, scratch: string, repo: string

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString()

function copy(name: string) {
  const userData = join(dir, name)
  mkdirSync(userData, { recursive: true })
  const db = openDb(':memory:')
  const ws = new Workspace(db, worktrees, false, userData)
  const storage = new StorageService(
    {
      userData,
      worktreesRoot: worktrees,
      trashRoot: join(userData, 'trash'),
      otherCaches: () => [],
      threads: () => [],
      releaseWorktrees: async () => false,
      worktreeClaim: (cwd) => ws.worktreeClaim(cwd),
      scratchpadRoot: ws.scratchpads.root,
      scratchpadClaim: (id) => ws.scratchpadClaim(id),
      scratchpadThreads: () =>
        new Map(
          ws.listTasks().map((task) => [
            task.id,
            {
              title: task.title,
              projectId: task.projectId,
              projectName: '',
              state: 'active' as const,
              busy: false,
              held: false,
              lastActiveAt: 0,
            },
          ]),
        ),
      removeScratchpad: (id) => ws.scratchpads.remove(id),
      emptyTrash: async () => {},
      limits: () => ({ worktreeDays: 1, cacheHours: 1, appFilesDays: 0, mediaDays: 0 }),
      attachmentsInUse: async () => new Set(),
    },
    undefined,
  )
  return { db, ws, storage }
}

const filled = (folder: string) => {
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'work.txt'), 'x'.repeat(8192))
  return folder
}

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-copies-')))
  worktrees = join(dir, 'shared', 'worktrees')
  scratch = join(dir, 'shared', 'scratch')
  repo = join(dir, 'shop')
  mkdirSync(worktrees, { recursive: true })
  mkdirSync(repo)
  sh(repo, 'init', '-q', '-b', 'main')
  for (const [key, value] of [
    ['user.email', 'ana@example.com'],
    ['user.name', 'Ana'],
    ['commit.gpgsign', 'false'],
  ])
    sh(repo, 'config', key!, value!)
  writeFileSync(join(repo, '.gitignore'), 'node_modules/\n')
  sh(repo, 'add', '-A')
  sh(repo, 'commit', '-q', '-m', 'init')
})
afterEach(async () => {
  await removalsSettled()
  rmSync(dir, { recursive: true, force: true })
})

it('never removes a scratchpad another copy made, or one it cannot tell is its own', async () => {
  const real = copy('real')
  const dev = copy('dev')
  const task = await real.ws.createTask({ projectId: NO_PROJECT, title: 'Report', mode: 'current' })
  const made = filled(real.ws.scratchpads.ensure(task.id))
  // From before folders were marked, and something a person put there.
  const unmarked = filled(join(scratch, 'from-an-older-version'))
  writeFileSync(join(scratch, 'notes.txt'), 'mine')

  await dev.storage.reclaim()
  const ids = dev.storage.items().map((item) => item.id)
  const result = await dev.storage.free(ids, ids)
  expect(result.removed).toEqual([])
  expect(dev.storage.items().filter((item) => item.removable)).toEqual([])
  await dev.ws.scratchpads.remove(task.id)
  for (const path of [made, unmarked, join(scratch, 'notes.txt')]) expect(existsSync(path)).toBe(true)

  // Nor the copy that made one, for the folder it has no proof of.
  await real.storage.reclaim()
  expect(existsSync(unmarked)).toBe(true)
  expect(existsSync(made)).toBe(true)
})

it('still frees what is left of a thread this copy deleted', async () => {
  const real = copy('real')
  const dev = copy('dev')
  const older = await real.ws.createTask({ projectId: NO_PROJECT, title: 'Old', mode: 'current' })
  await real.ws.deleteTask(older.id, false)
  // Left without a mark, as an older version made it, and with one, as a removal that failed leaves it.
  const unmarked = filled(join(scratch, older.id))
  const marked = filled(real.ws.scratchpads.ensure('never-recorded'))

  await dev.storage.reclaim()
  expect(existsSync(unmarked)).toBe(true)
  expect(existsSync(marked)).toBe(true)

  await real.storage.reclaim()
  expect(existsSync(unmarked)).toBe(false)
  expect(existsSync(marked)).toBe(false)
  expect(readdirSync(scratch)).toEqual([])
})

it('leaves another copy’s worktrees and their build output, and still offers this copy’s leftovers', async () => {
  const real = copy('real')
  const dev = copy('dev')
  const project = real.ws.createProject('Shop')
  const repository = await real.ws.addRepository(project.id, repo)
  const plan = await real.ws.planWorktrees(project.id, 'Fix checkout', [repository.id])
  const task = await real.ws.createTask({ projectId: project.id, title: 'Fix checkout', mode: 'worktree' }, plan)
  const [binding] = await real.ws.setupTask(task.id)
  const cwd = binding!.cwd
  const modules = filled(join(cwd, 'node_modules'))

  await dev.storage.reclaim()
  const ids = dev.storage.items().map((item) => item.id)
  expect(ids).toContain(`cache:${modules}`)
  expect((await dev.storage.free(ids, ids)).removed).toEqual([])
  expect(existsSync(modules)).toBe(true)

  await real.ws.deleteTask(task.id, false)
  await real.storage.measure()
  expect(real.storage.item(`worktree:${cwd}`)).toMatchObject({ thread: 'none', removable: true })
  expect(real.storage.item(`cache:${modules}`)).toMatchObject({ removable: true })

  // A worktree from before marks, known only by this copy's own record of it.
  rmSync(join(repo, '.git', 'worktrees', readdirSync(join(repo, '.git', 'worktrees'))[0]!, 'ramu-owner'))
  expect(await real.ws.worktreeClaim(cwd)).toBe('mine')
  expect(await dev.ws.worktreeClaim(cwd)).toBe('unknown')
})

// Read-only folders inside, as a Go module cache is kept, so deleting one needs its permissions changed first.
it.skipIf(process.platform === 'win32')(
  'finishes, permissions and all, only the removals this copy started',
  async () => {
    const holding = join(worktrees, '.ramu-removing')
    const readOnly = (name: string) => {
      const sealed = filled(join(holding, name, 'mod'))
      chmodSync(sealed, 0o555)
      return sealed
    }
    const mine = readOnly(asideName('a', join(dir, 'real')))
    const theirs = readOnly(asideName('b', join(dir, 'dev')))
    // From before asides named their copy.
    const unnamed = readOnly('c-00000000-0000-4000-8000-000000000000')
    try {
      await copy('real').storage.reclaim()
      await removalsSettled()
      expect(existsSync(mine)).toBe(false)
      for (const kept of [theirs, unnamed]) {
        expect(existsSync(join(kept, 'work.txt'))).toBe(true)
        expect(statSync(kept).mode & 0o777).toBe(0o555)
      }
    } finally {
      for (const path of [theirs, unnamed]) chmodSync(path, 0o755)
    }
  },
)

it('never expires trash it has no record of from a shared folder', async () => {
  const theirs = filled(join(dir, 'Ramu', '.trash', '2000-01-01', 'step', 'items'))
  const before = process.env.RAMU_FOLDER
  process.env.RAMU_FOLDER = join(dir, 'Ramu')
  try {
    await new ChoreTrash(openDb(':memory:')).sweep(Date.now(), 1)
  } finally {
    if (before === undefined) delete process.env.RAMU_FOLDER
    else process.env.RAMU_FOLDER = before
  }
  expect(existsSync(theirs)).toBe(true)
})
