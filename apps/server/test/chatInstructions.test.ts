import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { markInAppChat } from '../src/workspace/channelThreads'
import {
  ChatInstructionsService,
  chatInstructionsKey,
  noteInstructions,
  saveChatInstructions,
} from '../src/workspace/chatInstructions'
import { Workspace } from '../src/workspace/workspace'

let db: Db
let ws: Workspace
let chatId: string

beforeEach(async () => {
  db = openDb(':memory:')
  ws = new Workspace(db, join(mkdtempSync(join(tmpdir(), 'ramu-instructions-')), 'worktrees'))
  chatId = (await ws.createTask({ projectId: NO_PROJECT, title: 'Chat', mode: 'current' })).id
  markInAppChat(db, chatId, 'Chat')
})

describe('a chat’s standing instructions', () => {
  it('are saved, read and removed, within their limit, on a chat only', async () => {
    const changed = vi.fn()
    const service = new ChatInstructionsService(db, changed)
    expect(service.view(chatId)).toEqual({ text: '' })
    expect(ws.getTask(chatId).instructions).toBe('none')
    expect(service.set(chatId, '  Be brief.  ', 'person')).toMatchObject({ text: 'Be brief.', by: 'person' })
    expect(ws.getTask(chatId).instructions).toBe('set')
    expect(service.set(chatId, '', 'person')).toEqual({ text: '' })
    expect(changed).toHaveBeenCalledTimes(2)
    expect(() => service.set(chatId, 'x'.repeat(16_001), 'person')).toThrow(/16000/)
    const other = await ws.createTask({ projectId: NO_PROJECT, title: 'Scratch', mode: 'current' })
    expect(() => service.set(other.id, 'x', 'person')).toThrow(/Only a project/)
  })

  it('reach a resumed session once after they change', () => {
    expect(noteInstructions(db, chatId, true)).toBe('')
    saveChatInstructions(db, chatId, 'Be brief.', 'person')
    expect(noteInstructions(db, chatId, true)).toContain('Be brief.')
    expect(noteInstructions(db, chatId, true)).toBe('')
    saveChatInstructions(db, chatId, '', 'person')
    expect(noteInstructions(db, chatId, true)).toContain('removed them')
    // A new session is given them with its instructions, so nothing is said beside them.
    saveChatInstructions(db, chatId, 'Be thorough.', 'person')
    expect(noteInstructions(db, chatId, false)).toBe('')
    expect(noteInstructions(db, chatId, true)).toBe('')
  })

  it('go with the chat when it is deleted', async () => {
    saveChatInstructions(db, chatId, 'Be brief.', 'person')
    await ws.deleteTask(chatId, false)
    expect(db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(chatInstructionsKey(chatId))).toBeUndefined()
  })
})
