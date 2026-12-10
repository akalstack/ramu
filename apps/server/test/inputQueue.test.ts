import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { AttachmentStore } from '../src/attachments'
import { InputQueue } from '../src/agent/inputQueue'

const roots: string[] = []
const store = () => {
  const root = mkdtempSync(join(tmpdir(), 'ramu-input-'))
  roots.push(root)
  return new AttachmentStore(root)
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const drain = async (queue: InputQueue) => {
  const messages: SDKUserMessage['message']['content'][] = []
  for await (const message of queue) messages.push(message.message.content)
  return messages
}

it('keeps messages in the order they were pushed while attachments are read, and closes after them', async () => {
  const files = store()
  const image = files.add('shot.png', Buffer.from('image bytes'))
  const queue = new InputQueue()
  queue.push('look at this', [image])
  queue.push('and then this')
  queue.close()
  const [first, second, ...rest] = await drain(queue)
  expect(first).toEqual([
    expect.objectContaining({ type: 'text', text: expect.stringContaining('look at this') }),
    expect.objectContaining({ type: 'image', source: expect.objectContaining({ data: 'aW1hZ2UgYnl0ZXM=' }) }),
  ])
  expect(second).toBe('and then this')
  expect(rest).toEqual([])
})

it('still sends a message whose attachment can no longer be read, saying so', async () => {
  const files = store()
  const notes = files.add('notes.txt', Buffer.from('kept'))
  rmSync(notes.path)
  const queue = new InputQueue()
  queue.push('read my notes', [notes])
  queue.close()
  const [only] = await drain(queue)
  expect(only).toEqual(expect.stringContaining('read my notes'))
  expect(only).toEqual(expect.stringContaining('could not be read'))
})
