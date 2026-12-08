import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RamuTopic } from '@ramu/shared/types'

vi.mock('../src/i18n', () => ({ t: (text: string) => text }))
vi.mock('../src/workspace/workspace', () => ({ onHostEvent: () => () => {} }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
const { discardTopicDraft, openTopicDraft, startDraftTopic, topicDraft } = await import('../src/ramu/topicDraft')
const { selectTopic, selectedTopic } = await import('../src/ramu/topics')

const topic = (id: string, extra: Partial<RamuTopic> = {}): RamuTopic => ({
  id,
  taskId: `chat-${id}`,
  title: id,
  projects: [],
  createdAt: 0,
  closedAt: null,
  threadIds: [],
  channels: [],
  ...extra,
})

/** A host that answers the calls a draft makes, recording them in order. */
function fakeHost({ open = [] as RamuTopic[], sessions = [{ id: 's1' }] as { id: string; parentId?: string }[] } = {}) {
  const calls: [string, ...unknown[]][] = []
  const made = topic('new', { title: 'New topic 2' })
  const invoke = vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args])
    switch (method) {
      case 'ramuChat.topics':
        return calls.some(([name]) => name === 'ramuChat.topicCreate') ? [...open, made] : open
      case 'ramuChat.topicCreate':
        return made
      case 'agent.list':
        return sessions
      default:
        return undefined
    }
  })
  return { invoke: invoke as never, calls, made }
}

const message = { text: 'Plan the billing migration', attachments: [], context: [] }

describe('New topic draft', () => {
  beforeEach(() => discardTopicDraft())

  it('makes nothing on the host until it is sent, and choosing a chat lets it go', () => {
    openTopicDraft('mac', 'work')
    expect(topicDraft()).toEqual({ hostId: 'mac', folderId: 'work' })
    selectTopic('mac', 'other')
    expect(topicDraft()).toBeNull()
    expect(selectedTopic('mac')).toBe('other')
  })

  it('makes the topic with the next New topic name on its first message, then sends that message to its chat', async () => {
    const host = fakeHost({ open: [topic('a', { title: 'New topic' })] })
    const result = await startDraftTopic(host.invoke, { folderId: null }, message, [])
    expect(result).toEqual({ topic: host.made, sessionId: 's1', sent: true })
    expect(host.calls.map(([method]) => method)).toEqual([
      'ramuChat.topics',
      'ramuChat.topicCreate',
      'agent.list',
      'agent.submit',
    ])
    expect(host.calls[1]).toEqual(['ramuChat.topicCreate', { title: 'New topic 2' }])
    expect(host.calls[2]).toEqual(['agent.list', 'chat-new'])
    expect(host.calls[3]).toEqual(['agent.submit', 's1', 'Plan the billing migration', 'queue', [], []])
  })

  it('puts a topic started from a folder into that folder', async () => {
    const host = fakeHost({ open: [topic('a', { folderId: 'work' })] })
    await startDraftTopic(host.invoke, { folderId: 'work' }, message, [{ id: 'work', title: 'Work' }])
    const arrange = host.calls.find(([method]) => method === 'ramuChat.topicArrange')
    expect(arrange?.[1]).toEqual({
      folderIds: ['work'],
      topics: [
        { id: 'a', folderId: 'work' },
        { id: 'new', folderId: 'work' },
      ],
    })
    expect(host.calls.at(-1)?.[0]).toBe('agent.submit')
  })

  it('reports a message that did not go out, with the topic already made', async () => {
    const host = fakeHost({ sessions: [] })
    const result = await startDraftTopic(host.invoke, { folderId: null }, message, [])
    expect(result.sent).toBe(false)
    expect(result.topic).toBe(host.made)
    expect(host.calls.some(([method]) => method === 'agent.submit')).toBe(false)
  })
})
