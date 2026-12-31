import { describe, expect, it } from 'vitest'
import type { SocketFactory } from '../src/connectors/channels/discord'
import { SlackTransport } from '../src/connectors/channels/slack'
import type { IncomingEvent } from '../src/connectors/channels/transport'

type Call = { method: string; params: Record<string, string>; auth: string | null }

function fakeApi(answers: Record<string, unknown> = {}) {
  const calls: Call[] = []
  const request = (async (url: string | URL | Request, init?: RequestInit) => {
    const method = String(url).replace('https://slack.com/api/', '')
    calls.push({
      method,
      params: Object.fromEntries(new URLSearchParams(String(init?.body ?? ''))),
      auth: new Headers(init?.headers).get('authorization'),
    })
    const answer = answers[method]
    if (answer instanceof Response) return answer
    return Response.json(answer ?? { ok: true })
  }) as typeof fetch
  return { calls, request }
}

/** A Socket Mode connection that sends what the test scripts and records what the app sends back. */
class FakeSocket {
  sent: unknown[] = []
  urls: string[] = []
  private listeners = new Map<string, ((event: unknown) => void)[]>()
  factory: SocketFactory = (url) => {
    this.urls.push(url)
    this.listeners.clear()
    return {
      send: (data: string) => void this.sent.push(JSON.parse(data)),
      close: () => {},
      addEventListener: (type: string, listener: (event: unknown) => void) =>
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]),
    } as unknown as ReturnType<SocketFactory>
  }
  envelope(envelope: unknown) {
    for (const listener of this.listeners.get('message') ?? []) listener({ data: JSON.stringify(envelope) })
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const ANSWERS = {
  'auth.test': { ok: true, user_id: 'UBOT', user: 'ramu', team_id: 'T1', bot_id: 'B1' },
  'bots.info': { ok: true, bot: { app_id: 'A1' } },
  'apps.connections.open': { ok: true, url: 'wss://wss.slack.test/link' },
  'users.info': { ok: true, user: { name: 'budi', profile: { display_name: 'Budi' } } },
  'conversations.info': { ok: true, channel: { name: 'team' } },
}

describe('Slack channel', () => {
  it('checks both tokens and names the bot with a link to its messages', async () => {
    const { calls, request } = fakeApi(ANSWERS)
    const transport = new SlackTransport('xoxb-bot', 'xapp-app', request)
    expect(await transport.connect()).toEqual({
      id: 'UBOT',
      name: '@ramu',
      link: 'https://slack.com/app_redirect?app=A1&team=T1',
    })
    expect(calls.find((call) => call.method === 'apps.connections.open')?.auth).toBe('Bearer xapp-app')
    expect(calls.find((call) => call.method === 'auth.test')?.auth).toBe('Bearer xoxb-bot')
  })

  it('names the token Slack refused', async () => {
    const { request } = fakeApi({ ...ANSWERS, 'apps.connections.open': { ok: false, error: 'invalid_auth' } })
    await expect(new SlackTransport('xoxb-bot', 'xapp-app', request).connect()).rejects.toThrow(/app-level token/)
  })

  it('acknowledges every envelope and reads messages once, mentions, threads and button taps', async () => {
    const { request } = fakeApi(ANSWERS)
    const socket = new FakeSocket()
    const transport = new SlackTransport('xoxb-bot', 'xapp-app', request, socket.factory)
    const stop = new AbortController()
    const events: IncomingEvent[] = []
    const listening = transport.listen((event) => events.push(event), stop.signal)
    await tick()
    expect(socket.urls).toEqual(['wss://wss.slack.test/link'])
    socket.envelope({ type: 'hello' })
    const mention = {
      type: 'message',
      channel: 'C1',
      channel_type: 'channel',
      user: 'U2',
      text: '<@UBOT> can you fix this &amp; that?',
      ts: '1764936000.000100',
      thread_ts: '1764935000.000100',
      parent_user_id: 'UBOT',
    }
    socket.envelope({ envelope_id: 'e1', type: 'events_api', payload: { event: mention } })
    // The same mention also arrives as app_mention; it is read once.
    socket.envelope({ envelope_id: 'e2', type: 'events_api', payload: { event: { ...mention, type: 'app_mention' } } })
    socket.envelope({
      envelope_id: 'e3',
      type: 'events_api',
      payload: { event: { type: 'message', subtype: 'message_changed', channel: 'C1', ts: '1' } },
    })
    socket.envelope({
      envelope_id: 'e4',
      type: 'events_api',
      payload: { event: { type: 'message', channel: 'D9', channel_type: 'im', user: 'U2', text: 'hi', ts: '2.5' } },
    })
    socket.envelope({
      envelope_id: 'e5',
      type: 'interactive',
      payload: {
        type: 'block_actions',
        user: { id: 'U2', name: 'budi' },
        channel: { id: 'D9' },
        actions: [{ action_id: 'run:1', value: 'run:1' }],
      },
    })
    await tick()
    await tick()
    expect(socket.sent).toEqual(['e1', 'e2', 'e3', 'e4', 'e5'].map((envelope_id) => ({ envelope_id })))
    expect(events).toEqual([
      { kind: 'choice', choice: { conversationId: 'D9', sender: { id: 'U2', name: 'budi' }, data: 'run:1' } },
      {
        kind: 'message',
        message: {
          id: '1764936000.000100',
          // A message in a thread names it, so a thread opened for a topic routes there.
          conversation: { id: 'C1', kind: 'group', name: '#team', thread: '1764935000.000100' },
          sender: { id: 'U2', name: 'Budi' },
          text: '@ramu can you fix this & that?',
          at: 1764936000000,
          mentionsBot: true,
          replyTo: { id: '1764935000.000100', fromBot: true, sender: 'Budi', text: '' },
        },
      },
      {
        kind: 'message',
        message: {
          id: '2.5',
          conversation: { id: 'D9', kind: 'direct', name: 'Budi' },
          sender: { id: 'U2', name: 'Budi' },
          text: 'hi',
          at: 2500,
          mentionsBot: false,
        },
      },
    ])
    // Slack asks for a reconnect from time to time; a new connection is opened, not an error.
    socket.envelope({ type: 'disconnect', reason: 'refresh_requested' })
    await tick()
    expect(socket.urls).toHaveLength(2)
    stop.abort()
    await listening
  })

  it('reads reactions by their emoji, edits and deletions', async () => {
    const { request } = fakeApi(ANSWERS)
    const socket = new FakeSocket()
    const transport = new SlackTransport('xoxb-bot', 'xapp-app', request, socket.factory)
    const stop = new AbortController()
    const events: IncomingEvent[] = []
    const listening = transport.listen((event) => events.push(event), stop.signal)
    await tick()
    const event = (body: unknown) => socket.envelope({ envelope_id: 'e', type: 'events_api', payload: { event: body } })
    event({
      type: 'reaction_added',
      user: 'U2',
      reaction: '+1::skin-tone-3',
      item: { type: 'message', channel: 'D9', ts: '5.1' },
    })
    event({
      type: 'reaction_added',
      user: 'UBOT',
      reaction: 'eyes',
      item: { type: 'message', channel: 'D9', ts: '5.1' },
    })
    event({
      type: 'message',
      subtype: 'message_changed',
      channel: 'D9',
      channel_type: 'im',
      message: { type: 'message', user: 'U2', text: 'deploy preview', ts: '5.2' },
    })
    event({ type: 'message', subtype: 'message_deleted', channel: 'D9', deleted_ts: '5.2' })
    await tick()
    await tick()
    expect(events).toEqual([
      {
        kind: 'reaction',
        reaction: {
          conversationId: 'D9',
          messageId: '5.1',
          sender: { id: 'U2', name: 'Budi' },
          emoji: '👍',
          name: '+1',
        },
      },
      {
        kind: 'edited',
        message: {
          id: '5.2',
          conversation: { id: 'D9', kind: 'direct', name: 'Budi' },
          sender: { id: 'U2', name: 'Budi' },
          text: 'deploy preview',
          at: 5200,
          mentionsBot: false,
        },
      },
      { kind: 'deleted', conversationId: 'D9', messageId: '5.2' },
    ])
    stop.abort()
    await listening
  })

  it('stops with a clear reason when Socket Mode is turned off', async () => {
    const { request } = fakeApi(ANSWERS)
    const socket = new FakeSocket()
    const listening = new SlackTransport('xoxb-bot', 'xapp-app', request, socket.factory).listen(
      () => {},
      new AbortController().signal,
    )
    await tick()
    socket.envelope({ type: 'disconnect', reason: 'link_disabled' })
    await expect(listening).rejects.toThrow(/Socket Mode is off/)
  })

  it('replies in the thread with escaped text and buttons, and swaps its status reaction', async () => {
    const { calls, request } = fakeApi(ANSWERS)
    const socket = new FakeSocket()
    const transport = new SlackTransport('xoxb-bot', 'xapp-app', request, socket.factory)
    const stop = new AbortController()
    const listening = transport.listen(() => {}, stop.signal)
    await tick()
    socket.envelope({
      envelope_id: 'e2',
      type: 'events_api',
      payload: { event: { type: 'app_mention', channel: 'C1', user: 'U2', text: '<@UBOT> hi', ts: '5.1' } },
    })
    await tick()
    await tick()
    stop.abort()
    await listening
    calls.length = 0
    await transport.send('C1', 'Hi <!channel>', { replyTo: '5.1', choices: [{ label: 'Run it', data: 'run:1' }] })
    expect(calls[0]?.method).toBe('chat.postMessage')
    expect(calls[0]?.params).toMatchObject({ channel: 'C1', text: 'Hi &lt;!channel&gt;', thread_ts: '5.1' })
    expect(JSON.parse(calls[0]!.params.blocks!)).toEqual([
      { type: 'section', text: { type: 'mrkdwn', text: 'Hi &lt;!channel&gt;', verbatim: true } },
      {
        type: 'actions',
        elements: [
          { type: 'button', text: { type: 'plain_text', text: 'Run it' }, action_id: 'run:1', value: 'run:1' },
        ],
      },
    ])
    // A direct message is answered in place, not in a new thread.
    await transport.send('D9', 'Done.', { replyTo: '2.5' })
    expect(calls[1]?.params.thread_ts).toBeUndefined()
    calls.length = 0
    await transport.mark('C1', '5.1', 'working')
    await transport.mark('C1', '5.1', 'done')
    expect(calls.map((call) => `${call.method} ${call.params.name}`)).toEqual([
      'reactions.add eyes',
      'reactions.remove eyes',
      'reactions.add white_check_mark',
    ])
  })

  it('posts the same message whether or not it should notify, having no silent send', async () => {
    const { calls, request } = fakeApi(ANSWERS)
    const transport = new SlackTransport('xoxb-bot', 'xapp-app', request, new FakeSocket().factory)
    await transport.send('D9', 'Done.', { notify: 'never' })
    await transport.send('D9', 'Done.')
    expect(calls[0]!.params).toEqual(calls[1]!.params)
  })

  it('lists the channels it is in and each person once, across pages', async () => {
    const { calls, request } = fakeApi({
      'conversations.list': {
        ok: true,
        channels: [
          { id: 'C1', name: 'team', is_member: true },
          { id: 'C2', name: 'elsewhere', is_member: false },
          { id: 'D1', is_im: true, user: 'U1' },
        ],
      },
      'users.list': {
        ok: true,
        members: [
          { id: 'U1', profile: { display_name: 'Budi' } },
          { id: 'U2', real_name: 'Citra' },
          { id: 'UBOT', is_bot: true },
          { id: 'U3', deleted: true },
          { id: 'USLACKBOT' },
        ],
      },
    })
    expect(await new SlackTransport('xoxb-bot', 'xapp-app', request).chats()).toEqual([
      { id: 'C1', name: '#team', kind: 'group' },
      { id: 'D1', name: 'Budi', kind: 'direct' },
      { id: 'U2', name: 'Citra', kind: 'direct' },
    ])
    expect(calls.map((call) => call.method)).toEqual(['conversations.list', 'users.list'])

    const pages = [{ ok: true, members: [{ id: 'U9' }], response_metadata: { next_cursor: 'next' } }, { ok: true }]
    const paged = (async (url: string | URL | Request) =>
      Response.json(String(url).endsWith('users.list') ? pages.shift() : { ok: true })) as typeof fetch
    expect(await new SlackTransport('xoxb-bot', 'xapp-app', paged).chats()).toHaveLength(1)
    expect(pages).toEqual([])
  })

  it('uploads a picture and shares it in the thread', async () => {
    const { calls, request } = fakeApi({
      'files.getUploadURLExternal': { ok: true, upload_url: 'https://files.slack.test/up', file_id: 'F1' },
    })
    await new SlackTransport('xoxb-bot', 'xapp-app', request).sendFiles(
      'C1',
      [{ name: 'shot.png', mime: 'image/png', data: Buffer.from('png'), caption: 'After' }],
      { thread: '1.5' },
    )
    expect(calls.map((call) => call.method)).toEqual([
      'files.getUploadURLExternal',
      'https://files.slack.test/up',
      'files.completeUploadExternal',
    ])
    expect(calls[1]!.auth).toBeNull()
    expect(calls[2]!.params).toEqual({
      files: '[{"id":"F1","title":"After"}]',
      channel_id: 'C1',
      thread_ts: '1.5',
    })
  })

  it('shares several pictures in one message, and names the permission when it is missing', async () => {
    const { calls, request } = fakeApi({
      'files.getUploadURLExternal': { ok: true, upload_url: 'https://files.slack.test/up', file_id: 'F1' },
    })
    const files = ['a.png', 'b.png'].map((name) => ({ name, mime: 'image/png', data: Buffer.from('x') }))
    await new SlackTransport('xoxb-bot', 'xapp-app', request).sendFiles('C1', files)
    expect(calls.filter((call) => call.method === 'files.completeUploadExternal')).toHaveLength(1)
    expect(JSON.parse(calls.at(-1)!.params.files!)).toHaveLength(2)
    const refusing = fakeApi({
      'files.getUploadURLExternal': { ok: false, error: 'missing_scope', needed: 'files:write' },
    })
    await expect(
      new SlackTransport('xoxb-bot', 'xapp-app', refusing.request).sendFiles('C1', files),
    ).rejects.toMatchObject({ fix: expect.stringContaining('files:write') })
  })

  it('writes bold, links and edits as mrkdwn', async () => {
    const { calls, request } = fakeApi()
    const transport = new SlackTransport('xoxb-bot', 'xapp-app', request)
    await transport.send('D9', 'Itu **10 Des**: [PR #94](https://x.test/pr?a=1&b=2)')
    expect(calls[0]!.params.text).toBe('Itu *10 Des*: <https://x.test/pr?a=1&amp;b=2|PR #94>')
    await transport.edit('D9', '1.1', '## Done\n\n**yes** <!here>')
    expect(calls[1]!.params.text).toBe('*Done*\n\n*yes* &lt;!here&gt;')
  })

  it('reads one message with the files it holds', async () => {
    const files = [{ id: 'F1', name: 'log.png', mimetype: 'image/png', size: 9 }]
    const { request, calls } = fakeApi({
      ...ANSWERS,
      'conversations.history': { ok: true, messages: [{ ts: '5.1', user: 'U1', text: 'red &amp; broken', files }] },
    })
    const transport = new SlackTransport('xoxb-1', 'xapp-1', request)
    expect(await transport.readMessage('C1', '5.1')).toMatchObject({
      sender: 'Budi',
      text: 'red & broken',
      media: [{ kind: 'image', name: 'log.png' }],
    })
    expect(calls[0]!.params).toMatchObject({ channel: 'C1', latest: '5.1' })
    expect(await transport.readMessage('C1', '9.9')).toBeNull()
  })
})
