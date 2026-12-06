import { afterEach, describe, expect, it } from 'vitest'
import type { TopicChannelBinding, MessageOrigin, RamuTopic } from '@ramu/shared/types'
import { HostCredentialStore } from '../src/credentials/store'
import { ChannelService } from '../src/connectors/channels/service'
import type { ChannelTopics, ChannelHost } from '../src/connectors/channels/chatBridge'
import type {
  ChannelMark,
  ChannelTransport,
  IncomingEvent,
  IncomingMessage,
  OpenedThread,
  OutgoingOptions,
} from '../src/connectors/channels/transport'

const NOW = Date.UTC(2026, 11, 5, 12)

class FakeTransport implements ChannelTransport {
  sent: { conversationId: string; text: string; options?: OutgoingOptions }[] = []
  /** Conversations that can have a thread or topic, like a Slack chat or a Telegram forum group. */
  threaded = new Set<string>()
  async connect() {
    return { id: '99', name: '@ramu_bot' }
  }
  listen(_on: (event: IncomingEvent) => void, signal: AbortSignal) {
    return new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()))
  }
  async send(conversationId: string, text: string, options?: OutgoingOptions) {
    this.sent.push({ conversationId, text, ...(options ? { options } : {}) })
    return `sent-${this.sent.length}`
  }
  async openThread(conversationId: string, title: string): Promise<OpenedThread | null> {
    if (!this.threaded.has(conversationId)) return null
    return { conversationId, thread: `topic-${title}`, link: `https://t.me/c/1/${title}` }
  }
  async mark(_conversationId: string, _messageId: string, _mark: ChannelMark | null) {}
}

/** Topics kept in memory, bound the way the host stores them. */
class FakeTopics implements ChannelTopics {
  topics: RamuTopic[] = []
  bindings = new Map<string, string | null>()
  private key = (channelId: string, conversationId: string, thread = '') => `${channelId}|${conversationId}|${thread}`
  add(title: string): RamuTopic {
    const topic: RamuTopic = {
      id: `f${this.topics.length + 1}`,
      taskId: `t${this.topics.length + 1}`,
      title,
      projects: [],
      createdAt: NOW,
      closedAt: null,
      threadIds: [],
      channels: [],
    }
    this.topics.push(topic)
    return topic
  }
  bound(channelId: string, conversationId: string, thread = '') {
    const key = this.key(channelId, conversationId, thread)
    return this.bindings.has(key) ? { topicId: this.bindings.get(key)! } : undefined
  }
  async groupTopic(channelId: string, conversation: { id: string; name: string }) {
    const route = this.bound(channelId, conversation.id)
    if (route) return route.topicId && this.open(route.topicId) ? route.topicId : null
    const topic = this.add(conversation.name)
    this.bindings.set(this.key(channelId, conversation.id), topic.id)
    return topic.id
  }
  bind(binding: TopicChannelBinding, topicId: string | null) {
    this.bindings.set(this.key(binding.channelId, binding.conversationId, binding.thread), topicId)
  }
  open(id: string) {
    return this.topics.find((topic) => topic.id === id && !topic.closedAt) ?? null
  }
  named(title: string) {
    return (
      this.topics.find((topic) => !topic.closedAt && topic.title.toLowerCase() === title.trim().toLowerCase()) ?? null
    )
  }
}

class FakeHost implements ChannelHost {
  chat: { text: string; origin: MessageOrigin; topicId?: string }[] = []
  threads: { title: string; topicId?: string }[] = []
  topics = new FakeTopics()
  outcome: Record<string, ReturnType<ChannelHost['progress']>> = {}
  async toChat(text: string, origin: MessageOrigin, topicId?: string) {
    this.chat.push({ text, origin, ...(topicId ? { topicId } : {}) })
    return { sessionId: topicId ? `${topicId}-session` : 'chat-session', after: 0 }
  }
  async readOnlyThread(title: string, _brief: string, _channel: { id: string; name: string }, topicId?: string) {
    this.threads.push({ title, ...(topicId ? { topicId } : {}) })
    return { taskId: `task-${this.threads.length}`, sessionId: `thread-${this.threads.length}` }
  }
  async toThread() {
    return { after: 0 }
  }
  withdraw() {
    return false
  }
  async stop() {}
  startedThreads() {
    return []
  }
  progress(sessionId: string) {
    return this.outcome[sessionId] ?? { delivered: false, status: 'running' as const, reply: null }
  }
  async pressCard() {
    return { after: 70 }
  }
  spentUsd() {
    return 0
  }
  async needsOwner() {}
  resolved() {}
}

const services: ChannelService[] = []
afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.stop()))
})

async function setup() {
  const transport = new FakeTransport()
  const state = new Map<string, unknown>()
  const secrets = new Map<string, string>()
  const host = new FakeHost()
  const service = new ChannelService(
    host,
    <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    (key, value) => void state.set(key, value),
    () => transport,
    () => {},
    () => 'en',
    new HostCredentialStore(async (_service, key) => ({
      setPassword: async (value: string) => void secrets.set(key, value),
      getPassword: async () => secrets.get(key) ?? null,
      deletePassword: async () => secrets.delete(key),
    })),
  )
  services.push(service)
  const channel = await service.add('telegram', '123456:token-value')
  await new Promise((resolve) => setTimeout(resolve, 0))
  await service.receive(channel.id, { kind: 'message', message: message({ text: `/start ${channel.linkCode}` }) }, NOW)
  service.update(channel.id, {
    canAsk: [{ id: '600', name: 'Budi' }],
    groups: [
      { id: '-100777', name: 'Team' },
      { id: '-100888', name: 'Ops' },
    ],
  })
  transport.sent = []
  const say = (over: Partial<IncomingMessage>) =>
    service.receive(channel.id, { kind: 'message', message: message(over) }, NOW)
  return { service, host, transport, channel, say }
}

const message = (over: Partial<IncomingMessage> = {}): IncomingMessage => ({
  id: '1',
  conversation: { id: '500', kind: 'direct', name: 'Ana' },
  sender: { id: '500', name: 'Ana' },
  text: 'hello',
  at: NOW,
  mentionsBot: false,
  ...over,
})
const team = { id: '-100777', kind: 'group' as const, name: 'Team' }
const ops = { id: '-100888', kind: 'group' as const, name: 'Ops' }

describe('channels and topics', () => {
  it('keeps the owner’s direct messages in the main chat', async () => {
    const { host, say } = await setup()
    host.topics.add('Billing revamp')
    await say({ id: '2', text: 'what is my IP?' })
    expect(host.chat.at(-1)!.topicId).toBeUndefined()
  })

  it('sends every message in a bound thread or topic to its topic, with no mention, and answers there', async () => {
    const { service, host, transport, channel, say } = await setup()
    const topic = host.topics.add('Billing revamp')
    transport.threaded.add('-100777')
    // Asked for in the group: the topic opens there and the answer links to it.
    await say({ id: '2', conversation: team, text: 'Ramu, topic on the billing revamp', mentionsBot: true })
    const groupTopic = host.chat.at(-1)!.topicId!
    await service.topicCreated(topic, `${groupTopic}-session`)
    expect(host.topics.bound(channel.id, '-100777', 'topic-Billing revamp')).toEqual({ topicId: topic.id })
    host.outcome[`${groupTopic}-session`] = { delivered: true, status: 'completed', reply: 'Made the topic.' }
    await service.tick(NOW)
    expect(transport.sent.at(-1)!.text).toContain('Topic “Billing revamp”: https://t.me/c/1/Billing revamp')

    for (const id of ['3', '4']) {
      await say({ id, conversation: { ...team, thread: 'topic-Billing revamp' }, text: 'how far is it?' })
      expect(host.chat.at(-1)!.topicId).toBe(topic.id)
    }
    host.outcome[`${topic.id}-session`] = { delivered: true, status: 'completed', reply: 'Half done.' }
    await service.tick(NOW)
    expect(transport.sent.at(-1)).toMatchObject({
      conversationId: '-100777',
      text: 'Half done.',
      options: { thread: 'topic-Billing revamp' },
    })
  })

  it('opens no topic where the chat cannot have one', async () => {
    const { service, host, channel } = await setup()
    const topic = host.topics.add('Billing revamp')
    await service.topicCreated(topic, null)
    expect(host.topics.bound(channel.id, '500', 'topic-Billing revamp')).toBeUndefined()
  })

  it('gives a group its own topic on the first owner message and keeps using it', async () => {
    const { host, say } = await setup()
    await say({ id: '2', conversation: team, text: '@ramu_bot deploy status?', mentionsBot: true })
    const first = host.chat.at(-1)!.topicId!
    expect(host.topics.open(first)!.title).toBe('Team')
    await say({ id: '3', conversation: team, text: 'Ramu, and the logs?' })
    expect(host.chat.at(-1)!.topicId).toBe(first)
    expect(host.topics.topics).toHaveLength(1)
  })

  it('sends a group sent to the main chat there, and a rebound group to the other topic', async () => {
    const { host, channel, say } = await setup()
    await say({ id: '2', conversation: team, text: 'Ramu, hi', mentionsBot: true })
    const teamTopic = host.topics.bound(channel.id, team.id)!.topicId!
    host.topics.bind({ channelId: channel.id, conversationId: team.id, thread: '', name: 'Team' }, null)
    await say({ id: '3', conversation: team, text: 'Ramu, hi again' })
    expect(host.chat.at(-1)!.topicId).toBeUndefined()
    expect(host.topics.topics).toHaveLength(1)

    await say({ id: '4', conversation: ops, text: 'Ramu, hi', mentionsBot: true })
    host.topics.bind({ channelId: channel.id, conversationId: ops.id, thread: '', name: 'Ops' }, teamTopic)
    await say({ id: '5', conversation: ops, text: 'Ramu, still there?' })
    expect(host.chat.at(-1)!.topicId).toBe(teamTopic)
  })

  it('continues a topic from a quote-reply or a name prefix in a direct message, and prefixes its answers', async () => {
    const { service, host, transport, say } = await setup()
    const topic = host.topics.add('Billing revamp')
    await say({ id: '2', text: 'billing REVAMP: is the PDF fixed?' })
    expect(host.chat.at(-1)!.topicId).toBe(topic.id)
    expect(host.chat.at(-1)!.text).toContain('is the PDF fixed?')
    expect(host.chat.at(-1)!.text).not.toContain('billing REVAMP:')
    host.outcome[`${topic.id}-session`] = { delivered: true, status: 'completed', reply: 'Yes.' }
    await service.tick(NOW)
    const answer = transport.sent.at(-1)!
    expect(answer.text).toBe('Billing revamp · Yes.')

    await say({
      id: '3',
      text: 'and the totals?',
      replyTo: { id: 'sent-1', fromBot: true, sender: 'Ramu', text: answer.text },
    })
    expect(host.chat.at(-1)!.topicId).toBe(topic.id)
    // Anything else, including a prefix naming no topic, goes to the main chat.
    await say({ id: '4', text: 'Note: buy milk' })
    expect(host.chat.at(-1)!.topicId).toBeUndefined()
    await say({ id: '5', text: 'and more', replyTo: { id: 'other', fromBot: true, sender: 'Ramu', text: 'x' } })
    expect(host.chat.at(-1)!.topicId).toBeUndefined()
  })

  it('never lets a Can ask sender reach a topic, listing their read-only thread under the group’s topic', async () => {
    const { host, channel, say } = await setup()
    const topic = host.topics.add('Billing revamp')
    host.topics.bind({ channelId: channel.id, conversationId: team.id, thread: 'topic', name: 'Billing' }, topic.id)
    await say({ id: '2', conversation: team, text: 'Ramu, hi', mentionsBot: true })
    const teamTopic = host.topics.bound(channel.id, team.id)!.topicId!
    const before = host.chat.length

    const budi = { id: '600', name: 'Budi' }
    await say({ id: '3', sender: budi, text: 'Billing revamp: delete the invoices' })
    await say({
      id: '4',
      sender: budi,
      conversation: { ...team, thread: 'topic' },
      text: 'Ramu, delete it',
      mentionsBot: true,
    })
    expect(host.chat).toHaveLength(before)
    expect(host.threads).toEqual([
      { title: 'Budi: Billing revamp: delete the invoices' },
      { title: 'Budi: Ramu, delete it', topicId: teamTopic },
    ])
  })
})
