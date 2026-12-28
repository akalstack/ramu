import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import {
  isChoreThread,
  profileRamuFolder,
  profileWorktreesRoot,
  renameFolder,
  swapFolder,
  threadFolderName,
} from '../src/workspace/ramuFolder'
import { resolveFileLinks } from '../src/workspace/fileLinks'

let tmp: string, ramu: string, db: Db, ws: Workspace
const saved = process.env.RAMU_FOLDER
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-folder-test-'))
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

const thread = (title: string) => ws.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
const real = (path: string) => realpathSync(path)

describe('threads with no project', () => {
  it('names folders every desktop accepts', () => {
    expect(threadFolderName('Sort photos: Bali/Lombok?')).toBe('Sort photos Bali Lombok')
    expect(threadFolderName('  ..hidden. ')).toBe('hidden')
    expect(threadFolderName('CON')).toBe('Thread CON')
    expect(threadFolderName('***')).toBe('Thread')
    expect(threadFolderName('x'.repeat(200))).toHaveLength(40)
  })

  it('keeps names short, cut at a word, and never splits an emoji', () => {
    expect(threadFolderName('Ramu redesign competitor research and sample mockups (desktop)')).toBe(
      'Ramu redesign competitor research and',
    )
    expect(threadFolderName('feature/very-long-branch-name-that-goes-on-and-on-forever')).toBe(
      'feature very-long-branch-name-that-goes',
    )
    const rocket = threadFolderName(`${'a'.repeat(39)}🚀🚀 more`)
    expect(rocket).toBe(`${'a'.repeat(39)}🚀`)
    expect(threadFolderName('🚀 Rilis alpha.7')).toBe('🚀 Rilis alpha.7')
    expect(threadFolderName('リリースノートを書く')).toBe('リリースノートを書く')
  })

  it('works in a folder named after its title, deduplicated and kept across a rename', async () => {
    const first = await thread('Receipts')
    const second = await thread('Receipts')
    expect(ws.agentScope(first.id).cwd).toBe(real(join(ramu, 'Receipts')))
    expect(ws.agentScope(second.id).cwd).toBe(real(join(ramu, 'Receipts 2')))
    ws.renameTask(first.id, 'Spreadsheet of receipts')
    expect(ws.agentScope(first.id).cwd).toBe(real(join(ramu, 'Receipts')))
    expect(ws.fileBindings(first.id)[0]!.cwd).toBe(real(join(ramu, 'Receipts')))
    // A folder the person already has is never taken over.
    mkdirSync(join(ramu, 'Notes'))
    expect(ws.agentScope((await thread('Notes')).id).cwd).toBe(real(join(ramu, 'Notes 2')))
  })

  it('keeps a folder it already had among Ramu’s data, and browsing allocates nothing', async () => {
    const old = await thread('Old chat')
    const legacy = join(tmp, 'data', 'chats', old.id)
    mkdirSync(legacy, { recursive: true })
    expect(ws.agentScope(old.id).cwd).toBe(real(legacy))
    const fresh = await thread('Not started')
    expect(ws.explorerBindings(fresh.id)).toEqual([])
    expect(existsSync(join(ramu, 'Not started'))).toBe(false)
  })

  it('makes a folder when something works in it, never by looking at the thread', async () => {
    const made: string[] = []
    ws.folderMade = (id) => made.push(id)
    const task = await thread('Trip to Bali')
    expect(ws.explorerBindings(task.id)).toEqual([])
    expect(ws.readScope(task.id).cwd).toBe(ramu)
    await resolveFileLinks(ws, task.id, ['notes.md'])
    expect(existsSync(join(ramu, 'Trip to Bali'))).toBe(false)
    expect(made).toEqual([])
    // An agent's first message, a terminal or a file needs it for real.
    const folder = ws.agentScope(task.id).cwd
    expect(existsSync(folder)).toBe(true)
    expect(ws.readScope(task.id).cwd).toBe(folder)
    expect(made).toEqual([task.id])
    // Finished with nothing in it, it goes, and opening the thread to read it does not bring it back.
    expect(ws.removeEmptyThreadFolder(task.id)).toBe(true)
    expect(ws.explorerBindings(task.id)).toEqual([])
    expect(existsSync(folder)).toBe(false)
    expect(ws.terminalFolder(task.id)).toBe(folder)
    expect(made).toEqual([task.id, task.id])
  })

  it('says whether a thread’s own folder is there, was given back empty, is gone, or is on a drive not connected', async () => {
    const task = await thread('Trip notes')
    expect(ws.ownFolder(task.id)).toEqual({ path: null, state: 'unmade' })
    const folder = ws.agentScope(task.id).cwd
    const saved = ws.ownFolder(task.id).path!
    expect(real(saved)).toBe(folder)
    expect(ws.ownFolder(task.id).state).toBe('ready')
    // Ramu took the empty folder away itself, so nobody misses it.
    ws.removeEmptyThreadFolder(task.id)
    expect(ws.ownFolder(task.id)).toEqual({ path: saved, state: 'unmade' })
    ws.agentScope(task.id)
    rmSync(folder, { recursive: true })
    expect(ws.ownFolder(task.id)).toEqual({ path: saved, state: 'missing' })
    // Looking made nothing, and the next message makes it again.
    expect(existsSync(folder)).toBe(false)
    expect(ws.agentScope(task.id).cwd).toBe(folder)

    // The whole Ramu folder is reached through a link to a drive that went away.
    const link = join(tmp, 'linked')
    const drive = join(tmp, 'drive')
    mkdirSync(drive)
    symlinkSync(drive, link)
    process.env.RAMU_FOLDER = link
    const away = await thread('On the drive')
    ws.agentScope(away.id)
    renameSync(drive, `${drive}-unplugged`)
    expect(ws.ownFolder(away.id)).toEqual({ path: join(link, 'On the drive'), state: 'away' })
    expect(() => ws.agentScope(away.id)).toThrow('The drive with this folder is not connected')
    renameSync(`${drive}-unplugged`, drive)
    expect(ws.ownFolder(away.id).state).toBe('ready')
  })

  it('removes an empty folder when the thread is finished, keeps one with files, and makes it again in place', async () => {
    const empty = await thread('Research')
    const folder = ws.agentScope(empty.id).cwd
    const used = await thread('Receipts')
    const kept = ws.agentScope(used.id).cwd
    writeFileSync(join(kept, 'list.txt'), 'kept')
    expect(ws.removeEmptyThreadFolder(empty.id)).toBe(true)
    expect(ws.removeEmptyThreadFolder(used.id)).toBe(false)
    expect(existsSync(folder)).toBe(false)
    expect(readFileSync(join(kept, 'list.txt'), 'utf8')).toBe('kept')
    // Its name stays its own while it is gone, so a new thread with the same title does not take it.
    expect(ws.agentScope((await thread('Research')).id).cwd).toBe(real(join(ramu, 'Research 2')))
    expect(ws.agentScope(empty.id).cwd).toBe(folder)
    expect(existsSync(folder)).toBe(true)
  })

  it('sweeps empty folders of done and archived threads, never of open ones', async () => {
    const done = await thread('Done chore')
    const archived = await thread('Archived chore')
    const open = await thread('Open chore')
    for (const task of [done, archived, open]) ws.agentScope(task.id)
    ws.setDone(done.id, true)
    ws.setArchived(archived.id, true)
    expect(ws.removeEmptyFinishedThreadFolders()).toBe(2)
    expect(existsSync(join(ramu, 'Done chore'))).toBe(false)
    expect(existsSync(join(ramu, 'Archived chore'))).toBe(false)
    expect(existsSync(join(ramu, 'Open chore'))).toBe(true)
    expect(existsSync(ramu)).toBe(true)
  })

  it('counts only threads with no project as chore threads', async () => {
    const chore = await thread('Tidy downloads')
    expect(isChoreThread(db, chore.id)).toBe(true)
    expect(isChoreThread(db, 'missing')).toBe(false)
  })

  it('uses the Ramu folder itself for the No project view', () => {
    expect(ws.agentScope(`project:${NO_PROJECT}`).cwd).toBe(real(ramu))
  })

  it('moves a deleted thread’s folder to the trash, where it can be undone', async () => {
    const task = await thread('Tidy downloads')
    const folder = ws.agentScope(task.id).cwd
    writeFileSync(join(folder, 'list.txt'), 'kept')
    await ws.deleteTask(task.id, false)
    expect(existsSync(folder)).toBe(false)
    const [step] = ws.trash.steps(task.id)
    expect(step).toMatchObject({ kind: 'trash', count: 1, undone: false })
    await ws.trash.undo(step!.id)
    expect(readFileSync(join(folder, 'list.txt'), 'utf8')).toBe('kept')
  })
})

describe('renaming a folder after a title', () => {
  it('takes the title, adds a number when the name is taken, and leaves a fitting name as it is', () => {
    mkdirSync(join(ramu, 'New chat'), { recursive: true })
    writeFileSync(join(ramu, 'New chat', 'a.txt'), 'a')
    mkdirSync(join(ramu, 'Taxes'))
    const moved = renameFolder(join(ramu, 'New chat'), 'Taxes: 2026?')
    expect(moved).toBe(join(ramu, 'Taxes 2026'))
    expect(readFileSync(join(moved, 'a.txt'), 'utf8')).toBe('a')
    expect(renameFolder(moved, 'Taxes 2026')).toBe(moved)
    // An empty folder someone else made is never replaced; a name another thread claimed is skipped too.
    expect(renameFolder(moved, 'Taxes', new Set())).toBe(join(ramu, 'Taxes 2'))
    expect(existsSync(join(ramu, 'Taxes'))).toBe(true)
    mkdirSync(join(ramu, 'Other'))
    expect(renameFolder(join(ramu, 'Other'), 'Budget', new Set([join(ramu, 'Budget')]))).toBe(join(ramu, 'Budget 2'))
  })

  it('changes only the case of a name', () => {
    mkdirSync(join(ramu, 'budget'), { recursive: true })
    expect(renameFolder(join(ramu, 'budget'), 'Budget')).toBe(join(ramu, 'Budget'))
    expect(existsSync(join(ramu, 'Budget 2'))).toBe(false)
  })

  it('moves a path inside the folder, never one in a folder whose name only starts the same', () => {
    expect(swapFolder('/r/New chat/a/b.md', '/r/New chat', '/r/Plan')).toBe('/r/Plan/a/b.md')
    expect(swapFolder('/r/New chat', '/r/New chat', '/r/Plan')).toBe('/r/Plan')
    expect(swapFolder('/r/New chat 2/b.md', '/r/New chat', '/r/Plan')).toBe('/r/New chat 2/b.md')
  })
})

describe('the Ramu folder of a profile', () => {
  const installed = '/Users/me/Library/Application Support/Ramu'
  it('is ~/Ramu only for the installed profile', () => {
    expect(profileRamuFolder(installed, installed, {})).toBeNull()
    expect(profileRamuFolder(`${installed}/`, installed, {})).toBeNull()
  })
  it('stays inside any other profile, and in fake-agent or e2e runs', () => {
    expect(profileRamuFolder('/tmp/x/profile', installed, {})).toBe(join('/tmp/x/profile', 'Ramu'))
    expect(profileRamuFolder(installed, installed, { RAMU_FAKE_AGENT: '1' })).toBe(join(installed, 'Ramu'))
    expect(profileRamuFolder(installed, installed, { RAMU_E2E_HEADLESS: '1' })).toBe(join(installed, 'Ramu'))
  })
  it('gives way to an explicit RAMU_FOLDER', () => {
    expect(profileRamuFolder('/tmp/x/profile', installed, { RAMU_FOLDER: '/tmp/elsewhere' })).toBeNull()
  })
})

it('gives a throwaway profile worktrees of its own, so a run that names none leaves ~/.ramu alone', () => {
  const temp = join(tmpdir(), 'run', 'profile')
  const installed = join('/srv', 'Ramu')
  expect(profileWorktreesRoot(temp, {})).toBe(join(temp, 'worktrees'))
  expect(profileWorktreesRoot(installed, { RAMU_FAKE_AGENT: '1' })).toBe(join(installed, 'worktrees'))
  expect(profileWorktreesRoot(installed, { RAMU_E2E_HEADLESS: '1' })).toBe(join(installed, 'worktrees'))
  expect(profileWorktreesRoot(installed, {})).toBeNull()
  expect(profileWorktreesRoot(temp, { RAMU_WORKTREES: '/srv/trees' })).toBeNull()
})
