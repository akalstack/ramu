import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AGENT_SETTINGS,
  DEFAULT_APP_PREFERENCES,
  type AgentSettings,
  type Attachment,
  type MessageOrigin,
} from '@ramu/shared/types'
import { AgentService } from '../src/agent'
import { AttachmentStore } from '../src/attachments'
import { isReadOnlyThread } from '../src/agent/readOnlyThreads'
import type { QueryFn } from '../src/agent/types'
import { ChatBridge, type Asker } from '../src/connectors/channels/chatBridge'
import { openDb, type Db } from '../src/db'
import { fakeQuery } from '../src/providers/fakeAgent'
import { answersAsker, isAskerThread, isConversationThread, threadChatApp } from '../src/workspace/channelThreads'
import { Workspace } from '../src/workspace/workspace'

let db: Db
let tmp: string
let workspace: Workspace
let agents: AgentService
let bridge: ChatBridge
let launches: Options[]

/** The host as it is built at every start, over the same database. */
function host() {
  workspace = new Workspace(db, join(tmp, 'worktrees'))
  const query = ((args: Parameters<QueryFn>[0]) => {
    launches.push(args.options)
    return fakeQuery(args)
  }) as QueryFn
  agents = new AgentService(db, () => {}, query)
  vi.spyOn(agents, 'validateSettings').mockResolvedValue(undefined)
  vi.spyOn(agents, 'catalog').mockResolvedValue([])
  agents.preferences = () => ({ ...DEFAULT_APP_PREFERENCES })
  agents.scratchpad = (taskId) => workspace.scratchpads.ensure(taskId)
  agents.toolConnection = () => ({ url: 'http://127.0.0.1:9/mcp', token: 't' })
  bridge = new ChatBridge(
    db,
    workspace,
    agents,
    async (method, args) => {
      if (method !== 'agent.start') throw new Error(method)
      const [taskId, prompt, settings, files, , from] = args as [string, string, AgentSettings, string[], null, never]
      const attachments = files.map((id) => sent.find((file) => file.id === id)!)
      return agents.startReviewed(taskId, workspace.agentScope(taskId), prompt, settings, attachments, from)
    },
    { raise: () => {}, dismiss: () => {} },
    () => 0,
    { clear: async () => ({ cleared: false }) } as never,
    {
      dataDir: join(tmp, 'data'),
      attachments: new AttachmentStore(join(tmp, 'data', 'attachments')),
      folderOf: (taskId) => workspace.scratchpads.pathOf(taskId),
      exportArtifact: async (_session, id, format) => {
        if (id !== 'plan') throw new Error('Artifact version not found')
        return { name: `Plan.${format}`, mimeType: 'application/pdf', content: 'JVBERi0=', encoding: 'base64' }
      },
    },
  )
}

let sent: Attachment[]
beforeEach(() => {
  db = openDb(':memory:')
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-askers-')))
  launches = []
  const path = join(tmp, 'list.csv')
  writeFileSync(path, 'a,b')
  sent = [{ id: 'f1', name: 'list.csv', mimeType: 'text/csv', size: 3, path }]
  host()
})
afterEach(() => {
  agents.stopAll()
  vi.restoreAllMocks()
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

const asker = (senderId = 'dina', conversationId = 'family', thread = ''): Asker => ({
  place: { channelId: 'c1', conversationId, thread, senderId },
  channel: { id: 'c1', name: 'Telegram' },
  title: `${senderId} · ${conversationId}`,
})
const origin = (detail: string): MessageOrigin => ({
  kind: 'channel-message',
  channel: 'Telegram',
  sender: 'Dina',
  detail,
})
/** Sends a message and waits until the thread has answered it. */
async function ask(detail: string, who = asker(), files: Attachment[] = []) {
  const out = await bridge.toAsker(`prompt: ${detail}`, origin(detail), who, files)
  await expect.poll(() => bridge.turns(out.sessionId, out.after).length, { timeout: 5000 }).toBeGreaterThan(0)
  return out
}

describe('a Can ask sender’s lasting thread', () => {
  it('takes every message of that sender there, so earlier files and answers are at hand', async () => {
    expect(bridge.knowsAsker(asker().place)).toBe(false)
    const first = await ask('what is in it?', asker(), sent)
    expect(bridge.knowsAsker(asker().place)).toBe(true)
    const second = await ask('and the total?')
    expect(second).toMatchObject({ taskId: first.taskId, sessionId: first.sessionId })
    expect(second.after).toBeGreaterThan(first.after)
    // The earlier file can still be opened, for a request that came without it.
    const hook = launches.at(-1)!.hooks!.PreToolUse![0]!.hooks[0]!
    const read = await hook(
      { hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: sent[0]!.path } } as never,
      undefined,
      { signal: new AbortController().signal },
    )
    expect(read).toMatchObject({ hookSpecificOutput: { permissionDecision: 'allow' } })
    expect(workspace.getTask(first.taskId).title).toBe('dina · family')
    expect(isReadOnlyThread(db, first.taskId) && answersAsker(db, first.taskId)).toBe(true)
    expect(isAskerThread(db, first.taskId)).toBe(true)
    expect(workspace.getTask(first.taskId).channel?.asks).toBe(true)
    expect(isConversationThread(db, first.taskId)).toBe(false)
  })

  it('says who writes there and what they last wrote, which is what their calls are judged and asked by', async () => {
    const { taskId, sessionId } = await ask('light please')
    await ask('and the fan')
    expect(threadChatApp(db, taskId)).toEqual({ id: 'c1', owner: false, sender: 'dina' })
    expect(bridge.askerSaid(sessionId)).toEqual({ name: 'Dina', wrote: 'and the fan' })
  })

  it('gives out only files of its own folder or sent in it, and again after a cleanup', async () => {
    const { taskId, sessionId } = await ask('make a list', asker(), sent)
    const own = join(workspace.scratchpads.pathOf(taskId), 'totals.csv')
    writeFileSync(own, 'a,b')
    writeFileSync(join(tmp, 'private.csv'), 'a,b')
    const made = await bridge.outgoingFile(sessionId, own)
    if (typeof made === 'string') throw new Error(made)
    expect(made.file).toMatchObject({ name: 'totals.csv', mime: 'text/csv' })
    expect(await bridge.outgoingFile(sessionId, sent[0]!.path)).toMatchObject({ file: { name: 'list.csv' } })
    for (const path of [join(tmp, 'private.csv'), 'totals.csv', 'ramu://artifact/plan', join(tmp, 'data')])
      expect(await bridge.outgoingFile(sessionId, path), path).toBe('not-theirs')
    // Another sender's thread does not reach it.
    const other = await ask('and mine?', asker('budi'))
    expect(await bridge.outgoingFile(other.sessionId, own)).toBe('not-theirs')

    await bridge.filesSent(sessionId, 'telegram', [{ ...made, written: own }])
    expect(agents.eventsOfKinds(sessionId, ['files-sent'])).toMatchObject([
      { app: 'telegram', from: [own], files: [{ name: 'totals.csv', size: 3 }] },
    ])
    rmSync(own)
    const again = await bridge.outgoingFile(sessionId, own)
    if (typeof again === 'string') throw new Error(again)
    expect(again.file).toMatchObject({ name: 'totals.csv', data: Buffer.from('a,b') })
    // The kept copy is not kept a second time.
    await bridge.filesSent(sessionId, 'telegram', [{ ...again, written: own }])
    const [first, second] = agents.eventsOfKinds(sessionId, ['files-sent'])
    expect((second as { files: Attachment[] }).files).toEqual((first as { files: Attachment[] }).files)
  })

  it('gives the owner’s own thread any file but Ramu’s data, and artifacts as PDF or Word', async () => {
    const taskId = await bridge.conversationThread({
      place: { channelId: 'c1', conversationId: 'ana', thread: '' },
      channel: { id: 'c1', name: 'Telegram' },
      title: 'Telegram',
      kept: true,
    })
    const { id } = agents.start(taskId, workspace.agentScope(taskId), 'hi', DEFAULT_AGENT_SETTINGS)
    writeFileSync(join(tmp, 'report.csv'), 'a,b')
    mkdirSync(join(tmp, 'data'), { recursive: true })
    writeFileSync(join(tmp, 'data', 'ramu.db'), 'x')
    expect(await bridge.outgoingFile(id, join(tmp, 'report.csv'))).toMatchObject({ file: { name: 'report.csv' } })
    expect(await bridge.outgoingFile(id, join(tmp, 'data', 'ramu.db'))).toBe('private')
    // The same file in other letters, where the disk does not tell them apart.
    expect(typeof (await bridge.outgoingFile(id, join(tmp, 'DATA', 'Ramu.db')))).toBe('string')
    expect(await bridge.outgoingFile(id, 'ramu://artifact/plan')).toMatchObject({ file: { name: 'Plan.pdf' } })
    expect(await bridge.outgoingFile(id, 'ramu://artifact/host/plan#docx')).toMatchObject({
      file: { name: 'Plan.docx' },
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await bridge.outgoingFile(id, 'ramu://artifact/none')).toBe('gone')
  })

  it('is apart for each sender, group, forum topic and the direct chat, and from the owner’s', async () => {
    const ids = [
      await ask('hi'),
      await ask('hi', asker('budi')),
      await ask('hi', asker('dina', 'team')),
      await ask('hi', asker('dina', 'family', '7')),
      await ask('hi', asker('dina', 'dina')),
    ].map((out) => out.taskId)
    const owners = await bridge.conversationThread({
      place: { channelId: 'c1', conversationId: 'family', thread: '' },
      channel: { id: 'c1', name: 'Telegram' },
      title: 'Telegram · family',
      kept: false,
    })
    expect(new Set([...ids, owners]).size).toBe(6)
    expect(isReadOnlyThread(db, owners)).toBe(false)
    // Listed with the group's own conversation.
    expect(workspace.getTask(ids[1]!).channel).toMatchObject({ id: 'c1', beside: owners })
    expect(bridge.conversationThreads().map((thread) => thread.taskId)).not.toContain(ids[0])
  })

  it('makes one thread for two first messages at once, each with a turn of its own', async () => {
    const [one, two] = await Promise.all([
      bridge.toAsker('one', origin('one'), asker()),
      bridge.toAsker('two', origin('two'), asker()),
    ])
    expect(two.taskId).toBe(one.taskId)
    await expect.poll(() => bridge.turns(one.sessionId, 0).length, { timeout: 5000 }).toBe(2)
    expect(bridge.turns(one.sessionId, 0).map((turn) => turn.messages.flatMap((message) => message.details))).toEqual([
      ['one'],
      ['two'],
    ])
  })

  it('goes on after a restart, when marked done and when cleanup archived it', async () => {
    const first = await ask('one')
    agents.stopAll()
    host()
    expect(await ask('two')).toMatchObject({ taskId: first.taskId })
    workspace.setDone(first.taskId, true)
    expect(await ask('three')).toMatchObject({ taskId: first.taskId })
    expect(workspace.getTask(first.taskId).doneAt).toBeFalsy()
    workspace.setArchived(first.taskId, true, { kind: 'ramu' })
    expect(await ask('four')).toMatchObject({ taskId: first.taskId })
    expect(workspace.getTask(first.taskId).status).not.toBe('archived')
  })

  it('starts anew once the owner archived or deleted it, or moved it to another agent', async () => {
    const first = await ask('one')
    workspace.setArchived(first.taskId, true)
    const second = await ask('two')
    expect(second.taskId).not.toBe(first.taskId)
    expect(workspace.getTask(first.taskId).status).toBe('archived')
    await agents.stopAndWait(second.sessionId)
    await workspace.deleteTask(second.taskId, false, { remember: false })
    expect(bridge.knowsAsker(asker().place)).toBe(false)
    const third = await ask('three')
    expect(third.taskId).not.toBe(second.taskId)
    db.prepare("UPDATE agent_sessions SET provider = 'codex' WHERE id = ?").run(third.sessionId)
    expect((await ask('four')).taskId).not.toBe(third.taskId)
  })

  it('starts over in the same thread once the owner cleared it', async () => {
    const first = await ask('one', asker(), sent)
    await agents.clearInPlace(first.sessionId)
    expect(bridge.knowsAsker(asker().place)).toBe(false)
    const second = await ask('two')
    expect(second).toMatchObject({ taskId: first.taskId, after: 0 })
    expect(bridge.turns(second.sessionId, 0)).toHaveLength(1)
  })

  it('stays as an ordinary thread once the app is unlinked', async () => {
    const first = await ask('one')
    bridge.releaseConversations('c1')
    expect(isAskerThread(db, first.taskId)).toBe(false)
    // What it may reach does not widen with it.
    expect(answersAsker(db, first.taskId)).toBe(true)
  })
})
