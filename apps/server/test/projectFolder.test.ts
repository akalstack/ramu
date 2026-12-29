import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { chatContextKey } from '../src/workspace/chatContext'
import { measureFolder } from '../src/workspace/projectFolder'
import { Workspace } from '../src/workspace/workspace'

let tmp: string, ramu: string, db: Db, ws: Workspace
const saved = process.env.RAMU_FOLDER
const WEEK = 7 * 86_400_000

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-project-folder-'))
  ramu = join(tmp, 'Ramu')
  process.env.RAMU_FOLDER = ramu
  db = openDb(':memory:')
  ws = new Workspace(db, join(tmp, 'data', 'worktrees'))
})
afterEach(() => {
  process.env.RAMU_FOLDER = saved
  db.close()
  rmSync(tmp, { recursive: true, force: true })
})

/** A project with its folder, holding `files`. */
async function project(title: string, files: Record<string, string> = { 'list.txt': 'kept' }) {
  const task = await ws.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
  const folder = join(ramu, title)
  ws.agentScope(task.id)
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text)
  return { id: task.id, folder }
}

const session = (taskId: string, cwd: string) =>
  db
    .prepare(
      `INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES (?, ?, 'claude-code', ?, 'idle', 1)`,
    )
    .run(`s-${taskId}-${cwd}`, taskId, cwd)

const addRepository = (root: string) => {
  db.prepare("INSERT INTO projects (id, name, root, created_at) VALUES ('shop', 'shop', ?, 1)").run(root)
}

describe('deleting a project with files in its folder', () => {
  it('says what the folder holds, and keeps it where it is when the person chose so', async () => {
    const { id, folder } = await project('Taxes', { 'a.txt': 'abc', '.DS_Store': 'finder' })
    expect(await ws.ownProjectFolder(id)).toEqual({
      state: 'files',
      path: folder,
      name: 'Taxes',
      files: 1,
      bytes: 3,
      trashDays: 30,
    })
    expect(await ws.deleteTask(id, false, { folder: 'keep' })).toEqual({ state: 'kept', path: folder, name: 'Taxes' })
    expect(readFileSync(join(folder, 'a.txt'), 'utf8')).toBe('abc')
    expect(await ws.trash.folders()).toEqual([])
  })

  it.each([undefined, 'trash'] as const)(
    'moves it to the trash with the choice %s, and restores it',
    async (choice) => {
      const { id, folder } = await project('Taxes')
      const outcome = await ws.deleteTask(id, false, { folder: choice })
      expect(outcome).toMatchObject({ state: 'trashed', path: folder })
      expect(existsSync(folder)).toBe(false)
      const [listed, ...more] = await ws.trash.folders()
      expect(more).toEqual([])
      expect(listed).toMatchObject({ stepId: outcome!.stepId, name: 'Taxes', path: folder, count: 1 })
      expect(listed!.goesAt! - listed!.at).toBe(30 * 86_400_000)
      expect(await ws.trash.restoreFolder(listed!.stepId)).toEqual({ state: 'restored', path: folder })
      expect(readFileSync(join(folder, 'list.txt'), 'utf8')).toBe('kept')
      expect(await ws.trash.folders()).toEqual([])
      await expect(ws.trash.restoreFolder(listed!.stepId)).rejects.toThrow('no longer in the trash')
    },
  )

  it('restores nothing over a folder that is there again, and lists folders trashed before they were marked', async () => {
    const { id, folder } = await project('Taxes')
    const step = await ws.trash.trash(id, [folder], 'Folder of the deleted thread "Taxes"', null)
    expect((await ws.trash.folders()).map((entry) => entry.stepId)).toEqual([step.id])
    mkdirSync(folder)
    expect(await ws.trash.restoreFolder(step.id)).toEqual({ state: 'taken', path: folder })
    expect(existsSync(join(folder, 'list.txt'))).toBe(false)
  })

  it('never restores what an agent put in the trash from here', async () => {
    const { id, folder } = await project('Taxes')
    const step = await ws.trash.trash(id, [join(folder, 'list.txt')], 'Old list', null)
    expect(await ws.trash.folders()).toEqual([])
    await expect(ws.trash.restoreFolder(step.id)).rejects.toThrow('no longer in the trash')
  })

  it('removes an empty folder without asking', async () => {
    const { id, folder } = await project('Empty', { '.DS_Store': 'finder' })
    mkdirSync(join(folder, 'notes'))
    expect(await ws.ownProjectFolder(id)).toMatchObject({ state: 'none' })
    expect(await ws.deleteTask(id, false, { folder: 'keep' })).toBeNull()
    expect(existsSync(folder)).toBe(false)
    expect(await ws.trash.folders()).toEqual([])
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'says where the folder is when it cannot be moved',
    async () => {
      const { id, folder } = await project('Taxes')
      chmodSync(ramu, 0o500)
      try {
        const outcome = await ws.deleteTask(id, false, { folder: 'trash' })
        expect(outcome).toMatchObject({ state: 'failed', path: folder })
        expect(outcome!.error).toBeTruthy()
        expect(existsSync(join(folder, 'list.txt'))).toBe(true)
      } finally {
        chmodSync(ramu, 0o700)
      }
    },
  )
})

describe('a folder something else needs stays, whatever is chosen', () => {
  const stays = async (id: string, folder: string, why: object) => {
    expect(await ws.ownProjectFolder(id)).toMatchObject({ state: 'kept', ...why })
    expect(await ws.deleteTask(id, false, { folder: 'trash' })).toMatchObject({ state: 'kept', ...why })
    expect(existsSync(folder)).toBe(true)
  }

  it('with a repository in it', async () => {
    const { id, folder } = await project('Shop')
    mkdirSync(join(folder, 'shop'))
    addRepository(join(folder, 'shop'))
    await stays(id, folder, { kept: 'repository', by: 'shop' })
  })

  it('with a folder the person chose in it, for its own Context or another project’s', async () => {
    const own = await project('Own')
    ws.setAppState(chatContextKey(own.id), [{ kind: 'folder', path: own.folder }])
    await stays(own.id, own.folder, { kept: 'context', by: 'Own' })
    const lent = await project('Lent')
    const other = await project('Other')
    ws.setAppState(chatContextKey(other.id), [{ kind: 'folder', path: lent.folder }])
    await stays(lent.id, lent.folder, { kept: 'context', by: 'Other' })
  })

  it('leaves the repositories and folders of its Context alone when its own folder goes', async () => {
    const chosen = join(tmp, 'Documents')
    const repository = join(tmp, 'shop')
    for (const path of [chosen, repository]) mkdirSync(path)
    addRepository(repository)
    const { id, folder } = await project('Plans')
    ws.setAppState(chatContextKey(id), [
      { kind: 'folder', path: chosen },
      { kind: 'repository', id: 'shop' },
    ])
    expect(await ws.deleteTask(id, false)).toMatchObject({ state: 'trashed' })
    expect([folder, chosen, repository].map((path) => existsSync(path))).toEqual([false, true, true])
  })

  it('while another open thread works in it, but not once that thread is done', async () => {
    const { id, folder } = await project('Lead')
    const helper = await project('Helper')
    session(helper.id, folder)
    session(id, folder)
    expect(await ws.ownProjectFolder(id)).toMatchObject({ state: 'kept', kept: 'thread', by: 'Helper' })
    ws.setDone(helper.id, true)
    expect(await ws.ownProjectFolder(id)).toMatchObject({ state: 'files' })
  })

  it('while a command of another thread runs in it', async () => {
    const { id, folder } = await project('Lead')
    ws.runningInRamuFolder = () => [{ taskId: 'other', cwd: folder, what: 'vite' }]
    await stays(id, folder, { kept: 'command', by: 'vite' })
  })

  it('when it is not in the Ramu folder', async () => {
    const { id } = await project('Lead')
    const elsewhere = join(tmp, 'elsewhere')
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'mine.txt'), 'x')
    ws.setAppState(`thread-folder:${id}`, elsewhere)
    await stays(id, elsewhere, { kept: 'place' })
  })
})

it('stops counting a huge folder early and says there is more', async () => {
  const folder = join(tmp, 'huge')
  mkdirSync(folder)
  for (let i = 0; i < 12; i++) writeFileSync(join(folder, `${i}`), 'ab')
  expect(await measureFolder(folder, 10)).toEqual({ files: 10, bytes: 20, more: true })
  expect(await measureFolder(folder, 12)).toEqual({ files: 12, bytes: 24, more: false })
})

describe('leftover folders', () => {
  const later = () => Date.now() + 2 * WEEK
  const folderAt = (name: string, file?: string) => {
    const path = join(ramu, name)
    mkdirSync(path, { recursive: true })
    if (file) writeFileSync(join(path, file), 'x')
    return path
  }

  it('lists only old folders that nothing is linked to', async () => {
    const empty = folderAt('Old empty')
    const files = folderAt('Old files', 'a.txt')
    folderAt('.trash', 'x')
    writeFileSync(join(ramu, 'loose.txt'), 'x')
    const linked = await project('Linked')
    const archived = await project('Archived')
    session(archived.id, folderAt('Worked in'))
    ws.setArchived(archived.id, true)
    ws.setAppState(chatContextKey(linked.id), [{ kind: 'folder', path: folderAt('Chosen') }])
    const repo = join(folderAt('Holds a repository'), 'shop')
    mkdirSync(repo)
    addRepository(repo)
    expect(await ws.unlinkedFolders()).toEqual([])
    expect((await ws.unlinkedFolders(later())).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { path: empty, name: 'Old empty', empty: true },
      { path: files, name: 'Old files', empty: false },
    ])
  })

  it('lists none when the Ramu folder is itself in a repository', async () => {
    folderAt('Old files', 'a.txt')
    addRepository(ramu)
    expect(await ws.unlinkedFolders(later())).toEqual([])
  })

  it('moves the chosen ones to the trash, the empty ones as one step, and checks each again', async () => {
    for (const name of ['One', 'Two']) folderAt(name)
    folderAt('Files', 'a.txt')
    folderAt('Filled')
    folderAt('Used')
    const found = await ws.unlinkedFolders(later())
    expect(found).toHaveLength(5)
    writeFileSync(join(ramu, 'Filled', 'new.txt'), 'x')
    const reader = await project('Reader')
    session(reader.id, join(ramu, 'Used'))
    const stayed = await ws.trashUnlinked(found, later())
    expect(Object.fromEntries(stayed)).toEqual({
      [join(ramu, 'Filled')]: 'It holds files now; measure again.',
      [join(ramu, 'Used')]: 'Something uses it again; measure again.',
    })
    expect(['One', 'Two', 'Files', 'Filled', 'Used'].map((name) => existsSync(join(ramu, name)))).toEqual([
      false,
      false,
      false,
      true,
      true,
    ])
    const listed = await ws.trash.folders()
    expect(listed.map((entry) => entry.count).sort()).toEqual([1, 2])
    for (const { stepId } of listed) await ws.trash.restoreFolder(stepId)
    expect(existsSync(join(ramu, 'Files', 'a.txt'))).toBe(true)
    expect(existsSync(join(ramu, 'Two'))).toBe(true)
  })

  it('leaves one that changed in the last week', async () => {
    const path = folderAt('Lately', 'a.txt')
    const old = (Date.now() - 2 * WEEK) / 1000
    utimesSync(path, old, old)
    expect(await ws.unlinkedFolders()).toEqual([])
    utimesSync(join(path, 'a.txt'), old, old)
    expect(await ws.unlinkedFolders()).toHaveLength(1)
  })
})
