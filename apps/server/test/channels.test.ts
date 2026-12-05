import { afterEach, describe, expect, it } from 'vitest'
import type { MessageOrigin } from '@ramu/shared/types'
import { HostCredentialStore } from '../src/credentials/store'
import { ChannelService, type TransportFactory } from '../src/connectors/channels/service'
import type { ChannelHost } from '../src/connectors/channels/chatBridge'
import type {
  ChannelMark,
  ChannelTransport,
  IncomingEvent,
  IncomingMessage,
  OutgoingOptions,
} from '../src/connectors/channels/transport'

const NOW = Date.UTC(2026, 11, 5, 12)

class FakeTransport implements ChannelTransport {
  sent: { conversationId: string; text: string; options?: OutgoingOptions }[] = []
  marks: { messageId: string; mark: ChannelMark | null }[] = []
  async connect() {
    return { id: '99', name: '@ramu_bot' }
  }
  listen(_on: (event: IncomingEvent) => void, signal: AbortSignal) {
    return new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()))
  }
  edits: { conversationId: string; messageId: string; text: string }[] = []
  async send(conversationId: string, text: string, options?: OutgoingOptions) {
    this.sent.push({ conversationId, text, ...(options ? { options } : {}) })
    return String(this.sent.length)
  }
  async edit(conversationId: string, messageId: string, text: string) {
    this.edits.push({ conversationId, messageId, text })
  }
  async mark(_conversationId: string, messageId: string, mark: ChannelMark | null) {
    this.marks.push({ messageId, mark })
  }
}

class FakeHost implements ChannelHost {
  chat: { text: string; origin: MessageOrigin }[] = []
  threads: { title: string; brief: string }[] = []
  notes: { id: string; taskId?: string; title: string; body: string }[] = []
  resolvedIds: string[] = []
  outcome: Record<string, ReturnType<ChannelHost['progress']>> = {}
  spent = 0
  async toChat(text: string, origin: MessageOrigin) {
    this.chat.push({ text, origin })
    return { sessionId: 'chat-session', after: 10 }
  }
  async readOnlyThread(title: string, brief: string) {
    this.threads.push({ title, brief })
    return { taskId: `task-${this.threads.length}`, sessionId: `thread-${this.threads.length}` }
  }
  progress(sessionId: string) {
    return this.outcome[sessionId] ?? { delivered: false, status: 'running' as const, reply: null }
  }
  spentUsd(sessionIds: string[]) {
    return sessionIds.length ? this.spent : 0
  }
  async needsOwner(item: { id: string; taskId?: string; title: string; body: string }) {
    this.notes.push(item)
  }
  resolved(id: string) {
    this.resolvedIds.push(id)
  }
  titles: Record<string, string> = {}
  fixable = new Set<string>()
  fixed: string[] = []
  threadTitle(taskId: string) {
    return this.titles[taskId] ?? null
  }
  canFix(id: string) {
    return this.fixable.has(id)
  }
  async fix(id: string) {
    this.fixed.push(id)
    this.fixable.delete(id)
  }
}

const services: ChannelService[] = []
afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.stop()))
})

function makeService(transports: TransportFactory) {
  const state = new Map<string, unknown>()
  const secrets = new Map<string, string>()
  const credentials = new HostCredentialStore(async (_service, key) => ({
    setPassword: async (value: string) => void secrets.set(key, value),
    getPassword: async () => secrets.get(key) ?? null,
    deletePassword: async () => secrets.delete(key),
  }))
  const host = new FakeHost()
  const service = new ChannelService(
    host,
    <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    (key, value) => void state.set(key, value),
    transports,
    () => {},
    () => 'en',
    credentials,
  )
  services.push(service)
  return { service, host, state, secrets }
}

async function setup() {
  const transport = new FakeTransport()
  const made = makeService(() => transport)
  const channel = await made.service.add('telegram', '123456:token-value')
  // The listen loop starts on the next turn.
  await new Promise((resolve) => setTimeout(resolve, 0))
  return { ...made, transport, channel }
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

async function linkOwner(service: ChannelService, channelId: string, code: string) {
  await service.receive(channelId, { kind: 'message', message: message({ text: `/start ${code}` }) }, NOW)
}

describe('channels', () => {
  it('keeps the token in the credential store and only its name in state', async () => {
    const { state, secrets, channel } = await setup()
    expect(channel.account).toBe('@ramu_bot')
    // The bot's chat opens with the link code, so linking is one tap in Telegram.
    expect(channel.link).toBe(`https://t.me/ramu_bot?start=${channel.linkCode}`)
    expect(JSON.stringify([...state.values()])).not.toContain('token-value')
    expect([...secrets.values()].join()).toContain('token-value')
  })

  it('links the owner with the one-time code and sends their messages to Ramu’s chat', async () => {
    const { service, transport, host, channel } = await setup()
    await linkOwner(service, channel.id, channel.linkCode!)
    expect(service.list()[0]!.owner).toEqual({ id: '500', name: 'Ana' })
    expect(service.list()[0]!.linkCode).toBeNull()
    expect(transport.sent.at(-1)!.text).toMatch(/^Linked/)

    await service.receive(channel.id, { kind: 'message', message: message({ id: '2', text: 'what is my IP?' }) }, NOW)
    expect(host.chat).toHaveLength(1)
    expect(host.chat[0]!.origin).toMatchObject({ kind: 'channel-message', channel: 'Telegram', sender: 'Ana' })
    expect(host.chat[0]!.text).toContain('what is my IP?')
    expect(transport.marks).toEqual([{ messageId: '2', mark: 'working' }])

    // The answer goes back quoting the message once the chat's turn ends, and the status mark turns to done.
    await service.tick(NOW)
    expect(transport.sent).toHaveLength(1)
    host.outcome['chat-session'] = { delivered: true, status: 'completed', reply: '192.0.2.1' }
    await service.tick(NOW)
    expect(transport.sent.at(-1)).toEqual({ conversationId: '500', text: '192.0.2.1', options: { replyTo: '2' } })
    expect(transport.marks.at(-1)).toEqual({ messageId: '2', mark: 'done' })
    await service.tick(NOW)
    expect(transport.sent).toHaveLength(2)
  })

  it('writes a Live card the chat showed under its answer, from the same host data', async () => {
    const { service, transport, host, channel } = await setup()
    await linkOwner(service, channel.id, channel.linkCode!)
    await service.receive(channel.id, { kind: 'message', message: message({ id: '2', text: 'is the shop up?' }) }, NOW)
    host.outcome['chat-session'] = {
      delivered: true,
      status: 'completed',
      reply: 'The shop is down; Ramu is on it.',
      cards: [
        {
          projectId: 'p1',
          projectName: 'shop',
          uptime: {
            enabled: true,
            address: 'https://shop.example',
            source: 'saved',
            url: 'https://shop.example/',
            last: null,
            downSince: NOW,
            gap: null,
            incident: { taskId: 't1', openedAt: NOW, fixAskedAt: null },
            deployedAt: null,
          },
          incidentTitle: 'Down: shop.example',
          deploys: [],
          local: null,
          dailyCheck: null,
          autoDeploy: true,
        },
      ],
    }
    await service.tick(NOW)
    const text = transport.sent.at(-1)!.text.split('\n')
    expect(text[0]).toBe('The shop is down; Ramu is on it.')
    expect(text).toContain('shop · Down')
    expect(text).toContain('https://shop.example')
    expect(text).toContain('Ramu is looking into it in Down: shop.example.')
  })

  it('a wrong code links nobody and gets no reply', async () => {
    const { service, transport, channel } = await setup()
    await service.receive(channel.id, { kind: 'message', message: message({ text: '000000' }) }, NOW)
    expect(service.list()[0]!.owner).toBeNull()
    expect(transport.sent).toEqual([])
  })

  it('ignores senders not on the list without a reply, and counts them', async () => {
    const { service, transport, host, channel } = await setup()
    await linkOwner(service, channel.id, channel.linkCode!)
    const stranger = { id: '777', name: 'Eve' }
    for (const id of ['3', '4'])
      await service.receive(
        channel.id,
        {
          kind: 'message',
          message: message({ id, sender: stranger, conversation: { id: '777', kind: 'direct', name: 'Eve' } }),
        },
        NOW,
      )
    expect(host.chat).toEqual([])
    expect(transport.sent).toHaveLength(1)
    expect(service.list(NOW)[0]!.ignored).toEqual([{ id: '777', name: 'Eve', kind: 'sender', count: 2, last: NOW }])

    // Allowing them clears the count.
    service.update(channel.id, { canAsk: [stranger] })
    expect(service.list(NOW)[0]!.ignored).toEqual([])
  })

  it('runs a Can ask sender’s request as a read-only thread and asks the owner about a change', async () => {
    const { service, transport, host, channel } = await setup()
    await linkOwner(service, channel.id, channel.linkCode!)
    service.update(channel.id, { canAsk: [{ id: '600', name: 'Budi' }] })
    const budi = { id: '600', name: 'Budi' }
    await service.receive(
      channel.id,
      {
        kind: 'message',
        message: message({
          id: '7',
          sender: budi,
          conversation: { id: '600', kind: 'direct', name: 'Budi' },
          text: 'push the fix',
        }),
      },
      NOW,
    )
    expect(host.chat).toEqual([])
    expect(host.threads).toHaveLength(1)
    expect(host.threads[0]!.brief).toContain('You can only read here')
    expect(host.threads[0]!.brief).toContain('push the fix')

    host.outcome['thread-1'] = {
      delivered: true,
      status: 'completed',
      reply: 'The fix is ready on the branch.\nNEEDS OWNER: push the branch fix-login',
    }
    await service.tick(NOW)
    const toBudi = transport.sent.find((entry) => entry.conversationId === '600')!
    expect(toBudi.text).not.toContain('NEEDS OWNER')
    expect(toBudi.text).toContain('I asked the owner')
    expect(host.notes).toHaveLength(1)
    expect(host.notes[0]).toMatchObject({ taskId: 'task-1', body: 'push the branch fix-login' })
    const toOwner = transport.sent.find((entry) => entry.conversationId === '500' && entry.options?.choices)!
    const run = toOwner.options!.choices![0]!.data

    // Only the owner's tap counts, and it sends the request to Ramu's chat as the owner's own.
    await service.receive(
      channel.id,
      { kind: 'choice', choice: { conversationId: '600', sender: budi, data: run } },
      NOW,
    )
    expect(host.chat).toEqual([])
    await service.receive(
      channel.id,
      { kind: 'choice', choice: { conversationId: '500', sender: { id: '500', name: 'Ana' }, data: run } },
      NOW,
    )
    expect(host.chat).toHaveLength(1)
    expect(host.chat[0]!.text).toContain('push the branch fix-login')
    expect(host.resolvedIds).toEqual([host.notes[0]!.id])
  })

  it('stops Can ask requests at the channel’s monthly limit with a note to the owner', async () => {
    const { service, transport, host, channel } = await setup()
    await linkOwner(service, channel.id, channel.linkCode!)
    service.update(channel.id, { canAsk: [{ id: '600', name: 'Budi' }], limitUsd: 1 })
    const budi = message({
      sender: { id: '600', name: 'Budi' },
      conversation: { id: '600', kind: 'direct', name: 'Budi' },
    })
    await service.receive(channel.id, { kind: 'message', message: { ...budi, id: '8' } }, NOW)
    expect(host.threads).toHaveLength(1)
    host.spent = 1.5
    await service.receive(channel.id, { kind: 'message', message: { ...budi, id: '9' } }, NOW)
    expect(host.threads).toHaveLength(1)
    expect(transport.sent.at(-2)).toMatchObject({ conversationId: '600', options: { replyTo: '9' } })
    expect(transport.sent.at(-1)!.conversationId).toBe('500')
    expect(host.notes.at(-1)!.title).toContain('monthly limit')
  })

  it('in a group answers only an allowed sender who calls it, with the recent conversation', async () => {
    const { service, host, channel } = await setup()
    await linkOwner(service, channel.id, channel.linkCode!)
    const group = { id: '-100', kind: 'group' as const, name: 'Team' }
    const say = (id: string, sender: { id: string; name: string }, text: string, over: Partial<IncomingMessage> = {}) =>
      service.receive(
        channel.id,
        { kind: 'message', message: message({ id, sender, conversation: group, text, ...over }) },
        NOW,
      )
    const ana = { id: '500', name: 'Ana' }
    const eve = { id: '777', name: 'Eve' }

    // A group not on the list is ignored, and counted once it calls Ramu.
    await say('10', ana, '@ramu_bot hi', { mentionsBot: true })
    expect(host.chat).toEqual([])
    expect(service.list(NOW)[0]!.ignored[0]).toMatchObject({ id: '-100', kind: 'group' })
    service.update(channel.id, { groups: [{ id: '-100', name: 'Team' }] })

    await say('11', eve, 'the login page crashes on Safari')
    await say('12', ana, 'unrelated chatter')
    expect(host.chat).toEqual([])
    await say('13', eve, '@ramu_bot fix it', { mentionsBot: true })
    expect(host.chat).toEqual([])
    await say('14', ana, 'can you fix what Eve said above?', {
      replyTo: { id: '40', fromBot: true, sender: 'Ramu', text: 'Earlier answer' },
    })
    expect(host.chat).toHaveLength(1)
    expect(host.chat[0]!.text).toContain('Eve: the login page crashes on Safari')
    expect(host.chat[0]!.text).toContain('Earlier answer')
    expect(host.chat[0]!.origin).toMatchObject({ conversation: 'Team' })
  })

  it('with reactions off sends no marks', async () => {
    const { service, transport, host, channel } = await setup()
    await linkOwner(service, channel.id, channel.linkCode!)
    service.update(channel.id, { reactions: 'off' })
    await service.receive(channel.id, { kind: 'message', message: message({ id: '20' }) }, NOW)
    host.outcome['chat-session'] = { delivered: true, status: 'failed', reply: null }
    await service.tick(NOW)
    expect(transport.marks).toEqual([])
    expect(transport.sent.at(-1)!.text).toBe('That did not work this time.')
  })

  it('unlinking removes the token and stops answering', async () => {
    const { service, secrets, channel } = await setup()
    await service.remove(channel.id)
    expect(service.list()).toEqual([])
    expect(secrets.size).toBe(0)
  })
})

/** A WhatsApp number waiting to be scanned: it shows a link code until the test links it. */
class PairingTransport extends FakeTransport {
  unlinked = 0
  scanned: () => void = () => {}
  constructor(private readonly pairing: (qr: string | null) => void) {
    super()
  }
  override async connect() {
    this.pairing('qr-code-1')
    await new Promise<void>((resolve) => (this.scanned = resolve))
    this.pairing(null)
    return { id: '6281100000000', name: '+6281100000000', link: 'https://wa.me/6281100000000' }
  }
  async unlink() {
    this.unlinked++
  }
}

describe('channels without a bot token', () => {
  it('links WhatsApp by QR code, names the number once scanned, and signs it out on unlink', async () => {
    const made: PairingTransport[] = []
    const { service, secrets } = makeService((kind, secret, channel) => {
      expect(kind).toBe('whatsapp')
      expect(secret).toBeNull()
      const transport = new PairingTransport(channel.pairing)
      made.push(transport)
      return transport
    })
    const added = await service.add('whatsapp')
    expect(added).toMatchObject({ kind: 'whatsapp', account: '', link: '' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(service.list()[0]).toMatchObject({ qr: 'qr-code-1', state: 'connecting' })
    await expect(service.add('whatsapp')).rejects.toThrow(/already waiting/)
    made[0]!.scanned()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const linked = service.list()[0]!
    expect(linked).toMatchObject({ qr: null, state: 'connected', account: '+6281100000000' })
    // The owner's link opens the chat with the code already typed.
    expect(linked.link).toBe(`https://wa.me/6281100000000?text=${linked.linkCode}`)
    await service.remove(added.id)
    // The connected device is signed out, and the folder is cleared even if it was not.
    expect(made.map((transport) => transport.unlinked)).toEqual([1, 1])
    expect(secrets.size).toBe(0)
  })

  it('names the Slack token pasted in the wrong field before asking Slack', async () => {
    const { service } = makeService(() => new FakeTransport())
    await expect(service.add('slack', 'xapp-1-abc', 'xoxb-123')).rejects.toThrow(/starts with xoxb-/)
    await expect(service.add('slack', 'xoxb-123-abc')).rejects.toThrow(/starts with xapp-/)
    const slack = await service.add('slack', 'xoxb-123-abc', 'xapp-1-abc')
    expect(slack.kind).toBe('slack')
  })
})

describe('notices in the owner’s direct messages', () => {
  it('sends a finished thread with its title, and edits the message once it was dealt with anywhere', async () => {
    const { service, transport, host, channel } = await setup()
    await linkOwner(service, channel.id, channel.linkCode!)
    host.titles.t1 = 'Delivery ETA'
    await service.notify(channel.id, [{ kind: 'done', key: 'agent:s1', taskId: 't1', body: 'Agent work finished.' }])
    expect(transport.sent.at(-1)).toEqual({
      conversationId: '500',
      text: 'Delivery ETA\nAgent work finished.',
      options: {},
    })
    await service.handled((key) => key === 'agent:other')
    expect(transport.edits).toEqual([])
    // Deleting the thread counts too: what matches is the key or the thread.
    await service.handled((_key, taskId) => taskId === 't1')
    expect(transport.edits).toEqual([
      { conversationId: '500', messageId: '2', text: 'Delivery ETA\nAgent work finished.\n\n✓ Dealt with' },
    ])
    await service.handled(() => true)
    expect(transport.edits).toHaveLength(1)
  })

  it('merges notices that arrive together into one line', async () => {
    const { service, transport, channel } = await setup()
    await linkOwner(service, channel.id, channel.linkCode!)
    await service.notify(channel.id, [
      { kind: 'done', key: 'agent:a', body: 'Agent work finished.' },
      { kind: 'done', key: 'agent:b', body: 'Agent work finished.' },
      { kind: 'input', key: 'agent:c', body: 'An agent needs your input.' },
    ])
    expect(transport.sent.at(-1)!.text).toBe('1 thread needs you, 2 threads finished')
  })

  it('offers Fix it on a failing check and starts the fix when the owner taps it, once', async () => {
    const { service, transport, host, channel } = await setup()
    await linkOwner(service, channel.id, channel.linkCode!)
    host.fixable.add('check:pr:abc')
    await service.notify(channel.id, [
      { kind: 'check', key: 'check:pr:abc', title: '#7 Delivery ETA', body: 'Checks failed on your pull request.' },
    ])
    const [choice] = transport.sent.at(-1)!.options!.choices!
    expect(choice!.label).toBe('Fix it')
    // Short enough for Telegram's 64-byte button data, whatever the notice's id.
    expect(choice!.data.length).toBeLessThanOrEqual(64)
    const tap = (senderId: string) =>
      service.receive(channel.id, {
        kind: 'choice',
        choice: { conversationId: '500', sender: { id: senderId, name: 'x' }, data: choice!.data },
      })
    await tap('777')
    expect(host.fixed).toEqual([])
    await tap('500')
    expect(host.fixed).toEqual(['check:pr:abc'])
    await tap('500')
    expect(host.fixed).toEqual(['check:pr:abc'])
    expect(transport.sent.at(-1)!.text).toBe('That was already dealt with.')
  })

  it('names the conversation a request came from while its answer is pending', async () => {
    const { service, host, channel } = await setup()
    await linkOwner(service, channel.id, channel.linkCode!)
    await service.receive(channel.id, { kind: 'message', message: message({ id: '2', text: 'run the tests' }) }, NOW)
    expect(service.originOf('chat-session')).toEqual({ channel: channel.id, conversation: '500' })
    host.outcome['chat-session'] = { delivered: true, status: 'completed', reply: 'All green.' }
    await service.tick(NOW)
    expect(service.originOf('chat-session')).toBeUndefined()
  })

  it('refuses a notice while no owner is linked, so it goes to the phone instead', async () => {
    const { service, channel } = await setup()
    expect(service.owned()).toEqual([])
    await expect(
      service.notify(channel.id, [{ kind: 'done', key: 'agent:a', body: 'Agent work finished.' }]),
    ).rejects.toThrow()
  })
})
