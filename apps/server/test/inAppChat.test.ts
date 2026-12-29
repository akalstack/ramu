import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { InAppChat } from '../src/connectors/channels/inAppChat'
import { chatPlaces } from '../src/connectors/channels/chatPlaces'
import { isConversationThread, isInAppChat, openInAppChats, threadChatApp } from '../src/workspace/channelThreads'
import { CHAT_APP_GUIDANCE, IN_APP_CHAT_GUIDANCE, sessionGuidance } from '../src/agent/guidance'
import { registerChannelHandlers } from '../src/ipc/handlers/channels'
import { appPreferences } from '../src/ipc/preferences'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'

let dir: string
let db: Db
let workspace: Workspace
let changed: ReturnType<typeof vi.fn<() => void>>
let language: 'en' | 'id'

const chats = () => new InAppChat(db, workspace, () => language, changed)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-in-app-chat-'))
  db = openDb(':memory:')
  workspace = new Workspace(db, join(dir, 'worktrees'))
  changed = vi.fn<() => void>()
  language = 'en'
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const session = (taskId: string) =>
  db
    .prepare(
      'INSERT INTO agent_sessions (id,task_id,provider,cwd,covers,state,created_at,settings) VALUES (?,?,?,?,?,?,?,?)',
    )
    .run(`s-${taskId}`, taskId, 'claude-code', dir, '[]', 'idle', 0, JSON.stringify(DEFAULT_AGENT_SETTINGS))

describe('Projects in Ramu', () => {
  it('never hands out a chat that is arriving from another host, before its agent has started', async () => {
    const chat = chats()
    const arriving = await chat.start()
    db.prepare('INSERT INTO thread_links (id, group_id, target_task_id, depth, created_at) VALUES (?, ?, ?, ?, ?)').run(
      'link',
      'continued:["laptop","orig","key"]',
      arriving,
      0,
      0,
    )
    expect(await chat.start()).not.toBe(arriving)
  })

  it('makes no chat until the person starts one, then a conversation thread with no project marked as in the app', async () => {
    const chat = chats()
    expect(openInAppChats(db)).toEqual([])
    const [taskId, again] = await Promise.all([chat.start(), chat.start()])
    expect(again).toBe(taskId)
    expect(openInAppChats(db)).toEqual([taskId])
    const task = workspace.getTask(taskId)
    expect(task.title).toBe('New project')
    expect(task.channel).toEqual({ id: IN_APP_CHAT_ID, name: 'Project', inApp: true })
    // Kept by nothing: the person can archive or delete a chat like any thread.
    expect(task.channel?.kept).toBeUndefined()
    // The conversation machinery: reports wake it after a restart, it takes no agent slot, cleanup leaves it.
    expect(isConversationThread(db, taskId)).toBe(true)
    expect(isInAppChat(db, taskId)).toBe(true)
    // The owner's own conversation, so servers and skills kept to chats reach it with full access.
    expect(threadChatApp(db, taskId)).toEqual({ id: IN_APP_CHAT_ID, owner: true })
    expect(changed).toHaveBeenCalledOnce()
  })

  it('opens the chat never written in again, and adds another once the first has a conversation', async () => {
    const chat = chats()
    const first = await chat.start()
    expect(await chat.start()).toBe(first)
    session(first)
    const second = await chat.start()
    expect(second).not.toBe(first)
    expect(new Set(openInAppChats(db))).toEqual(new Set([first, second]))
  })

  it('starts and lists chats without reading any transcript or making an agent', async () => {
    const chat = chats()
    const prepare = vi.spyOn(db, 'prepare')
    const taskId = await chat.start()
    session(taskId)
    await chat.start()
    openInAppChats(db)
    expect(prepare.mock.calls.some(([sql]) => /SELECT\s+(e\.)?event\b/i.test(sql))).toBe(false)
    // Only the session the test made: starting a chat makes none until its first message.
    expect(db.prepare('SELECT COUNT(*) AS n FROM agent_sessions').get()).toEqual({ n: 1 })
  })

  it('changes nothing when an older app asks to turn them off', async () => {
    const chat = chats()
    const first = await chat.start()
    session(first)
    const save = vi.fn()
    const handlers = registerChannelHandlers({
      inAppChat: chat,
      savePreferences: save,
      channels: { list: () => [] },
      host: {},
    } as never)
    const answer = async (method: 'chats.enable' | 'channels.list', ...args: never[]) =>
      (handlers[method]!.run as (...args: never[]) => unknown)(...args)
    expect(await answer('chats.enable', false as never)).toEqual({ inAppChat: true })
    expect(await answer('channels.list')).toMatchObject({ inAppChat: true })
    expect(save).not.toHaveBeenCalled()
    expect(openInAppChats(db)).toEqual([first])
  })

  it('names a new chat in the host’s language', async () => {
    language = 'id'
    const taskId = await chats().start()
    expect(workspace.getTask(taskId).title).toBe('Proyek baru')
    expect(workspace.getTask(taskId).channel?.name).toBe('Proyek')
  })

  it('is always on, also on a host where it was saved off', () => {
    expect(appPreferences.parse({}).inAppChat).toBe(true)
    expect(appPreferences.parse({ inAppChat: false }).inAppChat).toBe(true)
    expect(DEFAULT_APP_PREFERENCES.inAppChat).toBe(true)
  })

  it('lets servers and skills be kept to the chats inside the app beside linked chat apps', () => {
    expect(chatPlaces({ list: () => [{ id: 'telegram-1' }] } as never)).toEqual(['telegram-1', IN_APP_CHAT_ID])
    expect(chatPlaces(undefined)).toBeUndefined()
  })

  it('gives a chat its orchestration guidance, which never talks about a chat app', () => {
    const text = sessionGuidance({
      questions: 'async',
      advisor: false,
      goal: null,
      memory: undefined,
      toolSearch: false,
      learning: undefined,
      orchestration: true,
      inAppChat: true,
    })
    expect(text).toContain(IN_APP_CHAT_GUIDANCE)
    expect(IN_APP_CHAT_GUIDANCE).toContain('thread_start')
    expect(IN_APP_CHAT_GUIDANCE).not.toMatch(/telegram|whatsapp|slack|discord|chat app/i)
    expect(
      sessionGuidance({
        questions: 'async',
        advisor: false,
        goal: null,
        memory: undefined,
        toolSearch: false,
        learning: undefined,
      }),
    ).not.toContain(IN_APP_CHAT_GUIDANCE)
  })

  it('tells a chat to delegate, and to end a report that needs nothing with (quiet)', () => {
    for (const guidance of [IN_APP_CHAT_GUIDANCE, CHAT_APP_GUIDANCE]) {
      expect(guidance).toContain('Answer questions and small lookups yourself.')
      expect(guidance).toContain("Don't read a repository's files to plan work; the thread you start reads them.")
      expect(guidance).toContain('A vague bug report is work')
      expect(guidance).toContain(
        'When a report or a note from Ramu needs nothing from the person, end with only (quiet).',
      )
    }
  })

  it('lists a chat’s open started and followed work since it was cleared, from the task list alone', async () => {
    const thread = (id: string, status = 'idle', doneAt: number | null = null) =>
      db
        .prepare(
          "INSERT INTO tasks (id, project_id, title, mode, status, created_at, done_at) VALUES (?, 'no-project', ?, 'current', ?, 0, ?)",
        )
        .run(id, id, status, doneAt)
    const started = (target: string, at: number, source = 'chat') =>
      db
        .prepare(
          'INSERT INTO thread_links (id, group_id, source_task_id, target_task_id, depth, created_at) VALUES (?, ?, ?, ?, 1, ?)',
        )
        .run(`link-${target}`, 'g', source, target, at)
    for (const id of ['chat', 'started', 'followed', 'done', 'archived', 'before', 'elsewhere', 'other-chat'])
      thread(id, id === 'archived' ? 'archived' : 'idle', id === 'done' ? 50 : null)
    started('started', 200)
    started('done', 200)
    started('archived', 200)
    started('before', 50)
    started('elsewhere', 200, 'other-chat')
    db.prepare(
      'INSERT INTO thread_followers (follower_task_id, target_task_id, reported, created_at) VALUES (?, ?, NULL, ?)',
    ).run('chat', 'followed', 300)
    const prepare = vi.spyOn(db, 'prepare')
    expect(
      workspace
        .chatWork('chat', 100)
        .map((task) => task.id)
        .sort(),
    ).toEqual(['followed', 'started'])
    // Transcripts are never read: no statement selects an event's body.
    expect(prepare.mock.calls.some(([sql]) => /SELECT\s+(e\.)?event\b/i.test(sql))).toBe(false)
  })
})
