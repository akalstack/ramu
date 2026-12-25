import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { InAppChat } from '../src/connectors/channels/inAppChat'
import { ChatFolderNames, currentFolderPath, type FolderMove } from '../src/workspace/chatFolderNames'
import { folderNamingKey } from '../src/workspace/ramuFolder'
import { resolveFileLink } from '../src/workspace/fileLinks'

let tmp: string, ramu: string, db: Db, ws: Workspace, names: ChatFolderNames
let busyAgents: boolean, commands: boolean
let moves: FolderMove[], terminalMoves: FolderMove[]
const saved = process.env.RAMU_FOLDER

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-chat-folders-'))
  ramu = join(tmp, 'Ramu')
  process.env.RAMU_FOLDER = ramu
  db = openDb(':memory:')
  ws = new Workspace(db, join(tmp, 'data', 'worktrees'))
  busyAgents = false
  commands = false
  moves = []
  terminalMoves = []
  names = new ChatFolderNames(db, ws, {
    // As the agents do: nothing moves while one of them is busy.
    followAgents: async (_taskId, _realFrom, move) => (busyAgents ? null : move()),
    commandsRunning: () => commands,
    followTerminals: (_taskId, move) => terminalMoves.push(move),
    moved: (_taskId, move) => moves.push(move),
  })
  ws.titled = (taskId, kind) => void names.titled(taskId, kind)
})
afterEach(() => {
  process.env.RAMU_FOLDER = saved
  db.close()
  rmSync(tmp, { recursive: true, force: true })
})

const real = (path: string) => realpathSync(path)
/** A new chat in Ramu, which works in its folder from its first message. */
const newChat = async () => {
  const id = await new InAppChat(db, ws, true, () => 'en').start()
  const folder = ws.agentScope(id).cwd
  // Written in, so the next New chat is a chat of its own.
  db.prepare(
    "INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES (?, ?, 'codex', ?, 'idle', 0)",
  ).run(`session-${id}`, id, folder)
  return { id, folder }
}
const pending = (taskId: string) => ws.getAppState<{ pending?: boolean }>(folderNamingKey(taskId), {}).pending === true

describe("a chat's folder", () => {
  it('is made as "New project" for the first message and renamed after the chat once it has a title', async () => {
    const { id, folder } = await newChat()
    expect(basename(folder)).toBe('New project')
    writeFileSync(join(folder, 'itinerary.md'), 'Day 1: Ubud')
    ws.setGeneratedTitle(id, 'Plan the Bali trip')
    await names.tick()
    const now = join(ramu, 'Plan the Bali trip')
    expect(existsSync(folder)).toBe(false)
    expect(readFileSync(join(now, 'itinerary.md'), 'utf8')).toBe('Day 1: Ubud')
    // The agent's folder and Explorer's root both follow.
    expect(ws.agentScope(id).cwd).toBe(real(now))
    expect(ws.fileBindings(id)[0]).toMatchObject({ repoId: 'general', cwd: real(now) })
    expect(ws.explorerBindings(id)[0]!.cwd).toBe(real(now))
    const move = { from: join(ramu, 'New project'), to: now, realFrom: folder, realTo: real(now) }
    expect(moves).toEqual([move])
    expect(terminalMoves).toEqual([move])
    expect(pending(id)).toBe(false)
    // A later title is the chat's own business: the folder keeps the first real name.
    ws.setGeneratedTitle(id, 'Bali trip, refined', true)
    await names.tick()
    expect(ws.agentScope(id).cwd).toBe(real(now))
  })

  it('gets a number when the name is taken, and the next new chat is "New project" again', async () => {
    mkdirSync(join(ramu, 'Taxes'), { recursive: true })
    const { id } = await newChat()
    ws.setGeneratedTitle(id, 'Taxes')
    await names.tick()
    expect(ws.agentScope(id).cwd).toBe(real(join(ramu, 'Taxes 2')))
    expect(existsSync(join(ramu, 'Taxes'))).toBe(true)
    expect(basename((await newChat()).folder)).toBe('New project')
  })

  it('waits while a command runs in it or an agent works, then renames', async () => {
    const { id, folder } = await newChat()
    commands = true
    ws.setGeneratedTitle(id, 'Build the site')
    await names.tick()
    expect(ws.agentScope(id).cwd).toBe(folder)
    expect(pending(id)).toBe(true)
    commands = false
    busyAgents = true
    await names.tick()
    expect(ws.agentScope(id).cwd).toBe(folder)
    expect(pending(id)).toBe(true)
    busyAgents = false
    await names.tick()
    expect(ws.agentScope(id).cwd).toBe(real(join(ramu, 'Build the site')))
  })

  it('never touches a folder the person renamed, moved or swapped', async () => {
    const renamed = await newChat()
    renameSync(renamed.folder, join(ramu, 'Mine'))
    ws.setGeneratedTitle(renamed.id, 'Groceries')
    await names.tick()
    expect(existsSync(join(ramu, 'Mine'))).toBe(true)
    expect(existsSync(join(ramu, 'Groceries'))).toBe(false)
    expect(pending(renamed.id)).toBe(false)

    const swapped = await newChat()
    // Another folder under the same name is not the one Ramu made; keep the old folder alive so ext4 cannot reuse its inode.
    renameSync(swapped.folder, join(ramu, 'Swapped aside'))
    mkdirSync(swapped.folder)
    ws.setGeneratedTitle(swapped.id, 'Recipes')
    await names.tick()
    expect(existsSync(swapped.folder)).toBe(true)
    expect(existsSync(join(ramu, 'Recipes'))).toBe(false)
  })

  it('keeps a folder from before until the person renames the chat', async () => {
    const { id, folder } = await newChat()
    // A chat whose folder Ramu made before it named chats' folders has no record of it.
    db.prepare('DELETE FROM app_state WHERE key = ?').run(folderNamingKey(id))
    ws.setGeneratedTitle(id, 'Old chat')
    await names.tick()
    expect(ws.agentScope(id).cwd).toBe(folder)
    ws.renameTask(id, 'Garden plans')
    await names.tick()
    expect(ws.agentScope(id).cwd).toBe(real(join(ramu, 'Garden plans')))
  })

  it('follows the person renaming the chat, again and again', async () => {
    const { id } = await newChat()
    ws.setGeneratedTitle(id, 'Trip')
    await names.tick()
    ws.renameTask(id, 'Trip to Bali')
    await names.tick()
    expect(ws.agentScope(id).cwd).toBe(real(join(ramu, 'Trip to Bali')))
    expect(existsSync(join(ramu, 'Trip'))).toBe(false)
  })

  it('leaves threads, which keep their folder, and a folder holding a project', async () => {
    const thread = await ws.createTask({ projectId: NO_PROJECT, title: 'Receipts', mode: 'current' })
    const kept = ws.agentScope(thread.id).cwd
    ws.renameTask(thread.id, 'Spreadsheet of receipts')
    await names.tick()
    expect(ws.agentScope(thread.id).cwd).toBe(kept)

    const { id, folder } = await newChat()
    mkdirSync(join(folder, 'shop'))
    ws.createProject('shop', join(folder, 'shop'))
    ws.setGeneratedTitle(id, 'Shop')
    await names.tick()
    expect(ws.agentScope(id).cwd).toBe(folder)
    expect(pending(id)).toBe(false)
  })

  it('opens links written before the rename at the file where it is now, in that chat only', async () => {
    const { id, folder } = await newChat()
    writeFileSync(join(folder, 'notes.md'), 'hello')
    ws.setGeneratedTitle(id, 'Notes')
    await names.tick()
    const link = `${folder}/notes.md`
    expect(currentFolderPath(ws, id, link)).toBe(join(real(join(ramu, 'Notes')), 'notes.md'))
    expect(await resolveFileLink(ws, id, link)).toMatchObject({ repoId: 'general', path: 'notes.md' })
    expect(await resolveFileLink(ws, id, `${join(ramu, 'New project')}/notes.md`)).toMatchObject({ path: 'notes.md' })
    // A new chat that now works in "New project" has its own files there; the old chat's links are not its business.
    const next = await newChat()
    expect(next.folder).toBe(folder)
    expect(currentFolderPath(ws, next.id, link)).toBe(link)
  })

  it('tries a failing rename a few times, then gives up', async () => {
    const { id } = await newChat()
    ws.setGeneratedTitle(id, 'Stuck')
    const failing = new ChatFolderNames(db, ws, {
      followAgents: async () => {
        throw new Error('EBUSY')
      },
      commandsRunning: () => false,
      followTerminals: () => {},
      moved: () => {},
    })
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (let n = 0; n < 6; n++) await failing.tick()
    quiet.mockRestore()
    expect(pending(id)).toBe(false)
  })
})
