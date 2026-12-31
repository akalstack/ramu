import { describe, expect, it } from 'vitest'
import { DiscordTransport, type SocketFactory } from '../src/connectors/channels/discord'
import type { IncomingEvent } from '../src/connectors/channels/transport'

type Call = { method: string; path: string; body: unknown; auth: string | null }

function fakeRest(answers: Record<string, unknown> = {}) {
  const calls: Call[] = []
  const request = (async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url).replace('https://discord.com/api/v10', '')
    const method = init?.method ?? 'GET'
    calls.push({
      method,
      path,
      body:
        init?.body instanceof FormData
          ? Object.fromEntries(init.body)
          : init?.body
            ? JSON.parse(String(init.body))
            : undefined,
      auth: new Headers(init?.headers).get('authorization'),
    })
    const answer = answers[`${method} ${path}`]
    if (answer instanceof Response) return answer
    if (answer === undefined) return new Response(null, { status: 204 })
    return Response.json(answer)
  }) as typeof fetch
  return { calls, request }
}

/** A gateway that sends what the test scripts and records what the bot sends. */
class FakeGateway {
  sent: { op: number; d: unknown }[] = []
  url = ''
  private listeners = new Map<string, ((event: unknown) => void)[]>()
  factory: SocketFactory = (url) => {
    this.url = url
    queueMicrotask(() => this.frame({ op: 10, d: { heartbeat_interval: 60_000 } }))
    return {
      send: (data: string) => void this.sent.push(JSON.parse(data) as { op: number; d: unknown }),
      close: () => {},
      addEventListener: (type: string, listener: (event: unknown) => void) =>
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]),
    } as unknown as ReturnType<SocketFactory>
  }
  frame(frame: unknown) {
    for (const listener of this.listeners.get('message') ?? []) listener({ data: JSON.stringify(frame) })
  }
  close(code: number) {
    for (const listener of this.listeners.get('close') ?? []) listener({ code })
  }
}

const ME = { id: '99', username: 'ramu', bot: true }

describe('Discord channel', () => {
  it('lists the text channels of its servers, naming the server when there are several', async () => {
    const { request } = fakeRest({
      'GET /users/@me/guilds': [
        { id: '1', name: 'Home' },
        { id: '2', name: 'Work' },
      ],
      'GET /guilds/1/channels': [
        { id: '10', name: 'general', type: 0 },
        { id: '11', name: 'voice', type: 2 },
      ],
      'GET /guilds/2/channels': [{ id: '20', name: 'news', type: 5 }],
    })
    expect(await new DiscordTransport('bot-secret', request).chats()).toEqual([
      { id: '10', name: '#general (Home)', kind: 'group' },
      { id: '20', name: '#news (Work)', kind: 'group' },
    ])
  })

  it('identifies with message content and reads messages, mentions, replies and button taps', async () => {
    const { calls, request } = fakeRest({
      'GET /users/@me': ME,
      'GET /gateway/bot': { url: 'wss://gateway.discord.gg' },
      'GET /channels/300': { name: 'team' },
    })
    const gateway = new FakeGateway()
    const transport = new DiscordTransport('bot-secret', request, gateway.factory)
    expect(await transport.connect()).toEqual({ id: '99', name: '@ramu' })
    const stop = new AbortController()
    const events: IncomingEvent[] = []
    const listening = transport.listen((event) => events.push(event), stop.signal)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(gateway.url).toBe('wss://gateway.discord.gg/?v=10&encoding=json')
    expect(gateway.sent[0]).toMatchObject({ op: 2, d: { token: 'bot-secret', intents: 46592 } })
    gateway.frame({
      op: 0,
      s: 1,
      t: 'MESSAGE_CREATE',
      d: {
        id: '11',
        channel_id: '300',
        guild_id: '1',
        author: { id: '600', username: 'budi', global_name: 'Budi' },
        content: '<@99> can you fix this?',
        timestamp: '2026-12-05T12:00:00.000Z',
        mentions: [ME],
        referenced_message: { id: '10', channel_id: '300', author: ME, content: 'Done.', timestamp: '' },
      },
    })
    gateway.frame({
      op: 0,
      s: 2,
      t: 'MESSAGE_CREATE',
      d: { id: '12', channel_id: '1', author: { id: '5', username: 'x', bot: true }, content: 'bot', timestamp: '' },
    })
    gateway.frame({
      op: 0,
      s: 3,
      t: 'INTERACTION_CREATE',
      d: {
        id: 'i1',
        token: 'tok',
        type: 3,
        channel_id: '400',
        user: { id: '500', username: 'ana' },
        data: { custom_id: 'run:1' },
      },
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(events).toEqual([
      {
        kind: 'message',
        message: {
          id: '11',
          conversation: { id: '300', kind: 'group', name: '#team' },
          sender: { id: '600', name: 'Budi' },
          text: '<@99> can you fix this?',
          at: Date.parse('2026-12-05T12:00:00.000Z'),
          mentionsBot: true,
          replyTo: { id: '10', fromBot: true, sender: 'ramu', text: 'Done.' },
        },
      },
      { kind: 'choice', choice: { conversationId: '400', sender: { id: '500', name: 'ana' }, data: 'run:1' } },
    ])
    expect(calls.find((call) => call.path === '/interactions/i1/tok/callback')?.body).toEqual({ type: 6 })
    expect(calls.every((call) => call.auth === 'Bot bot-secret')).toBe(true)
    stop.abort()
    await listening
  })

  it('reads reactions, edits and deletions, and skips a link preview filled in later', async () => {
    const { request } = fakeRest({
      'GET /users/@me': ME,
      'GET /gateway/bot': { url: 'wss://gateway.discord.gg' },
    })
    const gateway = new FakeGateway()
    const transport = new DiscordTransport('bot-secret', request, gateway.factory)
    const stop = new AbortController()
    const events: IncomingEvent[] = []
    const listening = transport.listen((event) => events.push(event), stop.signal)
    await new Promise((resolve) => setTimeout(resolve, 0))
    const ana = { id: '500', username: 'ana', global_name: 'Ana' }
    gateway.frame({
      op: 0,
      t: 'MESSAGE_REACTION_ADD',
      d: {
        user_id: '500',
        channel_id: '400',
        message_id: '20',
        member: { user: ana },
        emoji: { id: null, name: '👍' },
      },
    })
    // Ramu's own marks and a server's custom emoji are not answers.
    gateway.frame({
      op: 0,
      t: 'MESSAGE_REACTION_ADD',
      d: { user_id: '99', channel_id: '400', message_id: '20', emoji: { id: null, name: '👀' } },
    })
    gateway.frame({
      op: 0,
      t: 'MESSAGE_REACTION_ADD',
      d: { user_id: '500', channel_id: '400', message_id: '20', emoji: { id: '7', name: 'party' } },
    })
    gateway.frame({
      op: 0,
      t: 'MESSAGE_UPDATE',
      d: { id: '21', channel_id: '400', author: ana, content: 'deploy preview', timestamp: '2026-12-05T12:00:00.000Z' },
    })
    gateway.frame({ op: 0, t: 'MESSAGE_UPDATE', d: { id: '21', channel_id: '400', embeds: [] } })
    gateway.frame({ op: 0, t: 'MESSAGE_DELETE', d: { id: '21', channel_id: '400' } })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(events).toEqual([
      {
        kind: 'reaction',
        reaction: { conversationId: '400', messageId: '20', sender: { id: '500', name: 'Ana' }, emoji: '👍' },
      },
      {
        kind: 'edited',
        message: {
          id: '21',
          conversation: { id: '400', kind: 'direct', name: 'Ana' },
          sender: { id: '500', name: 'Ana' },
          text: 'deploy preview',
          at: Date.parse('2026-12-05T12:00:00.000Z'),
          mentionsBot: false,
        },
      },
      { kind: 'deleted', conversationId: '400', messageId: '21' },
    ])
    stop.abort()
    await listening
  })

  it('says how to turn on message content when Discord refuses the intent', async () => {
    const { request } = fakeRest({ 'GET /users/@me': ME, 'GET /gateway/bot': { url: 'wss://g' } })
    const gateway = new FakeGateway()
    const transport = new DiscordTransport('bot-secret', request, gateway.factory)
    const listening = transport.listen(() => {}, new AbortController().signal)
    await new Promise((resolve) => setTimeout(resolve, 0))
    gateway.close(4014)
    await expect(listening).rejects.toThrow(/Message Content Intent/)
  })

  it('replies quoting the message with buttons and no pings, and swaps its status reaction', async () => {
    const { calls, request } = fakeRest()
    const transport = new DiscordTransport('bot-secret', request)
    await transport.send('300', 'Hi @everyone', { replyTo: '11', choices: [{ label: 'Run it', data: 'run:1' }] })
    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: '/channels/300/messages',
      body: {
        content: 'Hi @everyone',
        allowed_mentions: { parse: [] },
        message_reference: { message_id: '11', fail_if_not_exists: false },
        components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Run it', custom_id: 'run:1' }] }],
      },
    })
    await transport.mark('300', '11', 'working')
    await transport.mark('300', '11', 'done')
    expect(calls.slice(1).map((call) => `${call.method} ${decodeURIComponent(call.path)}`)).toEqual([
      'PUT /channels/300/messages/11/reactions/👀/@me',
      'DELETE /channels/300/messages/11/reactions/👀/@me',
      'PUT /channels/300/messages/11/reactions/✅/@me',
    ])
  })

  it('suppresses notifications when asked, notifying once for a reply in parts', async () => {
    const { calls, request } = fakeRest()
    const transport = new DiscordTransport('bot-secret', request)
    const long = 'x'.repeat(2500)
    const flags = () => calls.splice(0).map((call) => (call.body as { flags?: number }).flags ?? 0)
    await transport.send('300', long, { notify: 'once' })
    expect(flags()).toEqual([4096, 0])
    await transport.send('300', long, { notify: 'never' })
    expect(flags()).toEqual([4096, 4096])
    await transport.send('300', long)
    expect(flags()).toEqual([0, 0])
  })

  it('uploads a picture to the conversation without pinging anyone', async () => {
    const { calls, request } = fakeRest()
    await new DiscordTransport('t', request).sendFiles('300', [
      { name: 'shot.png', mime: 'image/png', data: Buffer.from('png'), caption: 'After' },
      { name: 'two.png', mime: 'image/png', data: Buffer.from('png') },
    ])
    expect(calls).toMatchObject([{ method: 'POST', path: '/channels/300/messages' }])
    const body = calls[0]!.body as Record<string, unknown>
    expect(JSON.parse(body.payload_json as string)).toEqual({ content: 'After', allowed_mentions: { parse: [] } })
    expect((body['files[0]'] as File).name).toBe('shot.png')
    expect((body['files[1]'] as File).name).toBe('two.png')
  })

  it('says which permission is missing when the server does not let it attach files', async () => {
    const request = (async () =>
      Response.json({ message: 'Missing Permissions', code: 50013 }, { status: 403 })) as typeof fetch
    await expect(
      new DiscordTransport('t', request).sendFiles('300', [
        { name: 'a.pdf', mime: 'application/pdf', data: Buffer.from('x') },
      ]),
    ).rejects.toMatchObject({ fix: expect.stringContaining('Attach Files') })
  })

  it('keeps Discord’s bold and turns what it cannot show into text', async () => {
    const { calls, request } = fakeRest()
    const transport = new DiscordTransport('t', request)
    await transport.send(
      '300',
      'Yang terakhir ke-log itu **10 Des**:\n\n- DEV-626: 1 jam\n\nDraft **14 Des (1,5 jam)**, tapi **belum di-post**.' +
        '\n\n| Issue | Time |\n|---|---|\n| DEV-626 | 1h |\n\n- [x] 2*3*4 in file_name',
    )
    expect((calls[0]!.body as { content: string }).content).toBe(
      'Yang terakhir ke-log itu **10 Des**:\n\n- DEV-626: 1 jam\n\nDraft **14 Des (1,5 jam)**, tapi **belum di-post**.' +
        '\n\n**Issue: Time**\n• DEV-626: 1h\n\n☑ 2\\*3\\*4 in file_name',
    )
  })
})
