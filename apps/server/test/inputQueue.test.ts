import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { AttachmentStore } from '../src/attachments'
import { InputQueue, reportsOrigin, reportsText, withUpdates } from '../src/agent/inputQueue'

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

const finished = (taskId: string, detail: string, more: Record<string, unknown> = {}) => ({
  id: `${taskId}-${detail}`,
  mode: 'queue' as const,
  joins: true as const,
  text: `Thread ${taskId} finished: ${detail}`,
  brief: `${taskId}: ${detail}`,
  from: { kind: 'thread-report' as const, taskId, title: taskId, outcome: 'completed' as const, detail, ...more },
})

it('shows one thread once however often it reported while the reports waited', () => {
  const reports = [finished('pickers', 'Kept the tooltip.'), finished('pickers', 'Committed it.')]
  expect(reportsOrigin(reports)).toEqual(expect.objectContaining({ taskId: 'pickers', detail: 'Committed it.' }))
  expect(reportsOrigin(reports)).not.toHaveProperty('also')
  expect(reportsText(reports)).toBe('Thread pickers finished: Committed it.')
  expect(withUpdates(reports[0]!, [reports[1]!])).toBe('Thread pickers finished: Committed it.')
  // With another thread's report, the digest counts threads.
  const both = [...reports, finished('trays', 'One line each.')]
  expect(reportsText(both)).toContain('2 threads you started or follow have finished')
  expect(reportsText(both)).not.toContain('Kept the tooltip')
})

it('keeps the question only an earlier report asked', () => {
  const asked = {
    ...finished('pickers', 'Which width?', { outcome: 'needs-input' }),
    brief: undefined,
    text: 'Thread pickers needs you.',
  }
  const reports = [asked, finished('pickers', 'Committed it.')]
  expect(reportsOrigin(reports)).toMatchObject({
    outcome: 'completed',
    earlier: [{ outcome: 'needs-input', words: 'Which width?' }],
  })
  expect(reportsText(reports)).toContain('Thread pickers needs you.')
  expect(reportsText(reports)).toContain('Thread pickers finished: Committed it.')
})
