import { describe, expect, it } from 'vitest'
import { TelegramTransport } from '../src/connectors/channels/telegram'
import type { IncomingEvent } from '../src/connectors/channels/transport'

type Call = { method: string; body: Record<string, unknown> }

/** Answers each Bot API method from a script; getUpdates hands out one batch, then ends the test's listen loop. */
function fakeTelegram(answers: Record<string, unknown>, updates: unknown[] = [], stop?: AbortController) {
  const calls: Call[] = []
  let polled = false
  const request = (async (url: string | URL | Request, init?: RequestInit) => {
    const method = String(url).split('/').at(-1)!
    const body =
      init?.body instanceof FormData
        ? Object.fromEntries(init.body)
        : (JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
    calls.push({ method, body })
    if (method === 'getUpdates') {
      if (polled) stop?.abort()
      const batch = polled ? [] : updates
      polled = true
      return Response.json({ ok: true, result: batch })
    }
    const answer = answers[method]
    if (answer instanceof Response) return answer
    return Response.json({ ok: true, result: answer ?? true })
  }) as typeof fetch
  return { calls, request }
}

const ME = { id: 99, is_bot: true, first_name: 'Ramu', username: 'ramu_bot' }

describe('Telegram channel', () => {
  it('reads a command picked from the menu in a group as meant for the bot, and offers that menu', async () => {
    const stop = new AbortController()
    const command = (id: number, text: string) => ({
      update_id: id,
      message: {
        message_id: id,
        from: { id: 500, first_name: 'Ana' },
        chat: { id: -100, type: 'supergroup', title: 'Team' },
        date: 1_800_000_000,
        text,
        entities: [{ type: 'bot_command', offset: 0, length: text.length }],
      },
    })
    const { calls, request } = fakeTelegram(
      { getMe: ME },
      [command(1, '/clear@Ramu_Bot'), command(2, '/clear@other_bot')],
      stop,
    )
    const transport = new TelegramTransport('123:secret', request, undefined, () => 'id')
    await transport.connect()
    const events: IncomingEvent[] = []
    await transport.listen((event) => events.push(event), stop.signal)
    expect(events.map((event) => event.kind === 'message' && event.message.mentionsBot)).toEqual([true, false])
    expect(calls.find((call) => call.method === 'setMyCommands')?.body.commands).toContainEqual({
      command: 'help',
      description: 'Tampilkan perintah',
    })
  })

  it('names the bot and reads messages, mentions, replies and button taps', async () => {
    const stop = new AbortController()
    const updates = [
      {
        update_id: 5,
        message: {
          message_id: 11,
          from: { id: 600, first_name: 'Budi', last_name: 'S' },
          chat: { id: -100, type: 'supergroup', title: 'Team' },
          date: 1_800_000_000,
          text: '@Ramu_Bot can you fix this?',
          entities: [{ type: 'mention', offset: 0, length: 9 }],
          reply_to_message: {
            message_id: 10,
            from: ME,
            chat: { id: -100, type: 'supergroup' },
            date: 1,
            text: 'Done.',
          },
        },
      },
      {
        update_id: 6,
        message: {
          message_id: 12,
          from: { id: 1, is_bot: true },
          chat: { id: 1, type: 'private' },
          date: 1,
          text: 'bot',
        },
      },
      { update_id: 7, message: { message_id: 13, from: { id: 600 }, chat: { id: 600, type: 'private' }, date: 1 } },
      {
        update_id: 8,
        callback_query: {
          id: 'q1',
          from: { id: 500, username: 'ana' },
          message: { message_id: 14, chat: { id: 500, type: 'private' }, date: 1 },
          data: 'run:abc',
        },
      },
    ]
    const { calls, request } = fakeTelegram({ getMe: ME }, updates, stop)
    const transport = new TelegramTransport('123:secret', request)
    expect(await transport.connect()).toEqual({ id: '99', name: '@ramu_bot' })
    const events: IncomingEvent[] = []
    await transport.listen((event) => events.push(event), stop.signal)
    expect(events).toEqual([
      {
        kind: 'message',
        message: {
          id: '11',
          conversation: { id: '-100', kind: 'group', name: 'Team' },
          sender: { id: '600', name: 'Budi S' },
          text: '@Ramu_Bot can you fix this?',
          at: 1_800_000_000_000,
          mentionsBot: true,
          replyTo: { id: '10', fromBot: true, sender: 'Ramu', text: 'Done.' },
        },
      },
      { kind: 'choice', choice: { conversationId: '500', sender: { id: '500', name: '@ana' }, data: 'run:abc' } },
    ])
    // The next poll starts after the last update, so nothing is read twice, and the tap is acknowledged.
    expect(calls.filter((c) => c.method === 'getUpdates').at(-1)!.body.offset).toBe(9)
    expect(calls.some((c) => c.method === 'answerCallbackQuery' && c.body.callback_query_id === 'q1')).toBe(true)
  })

  it('reads reactions added in a chat and edited messages', async () => {
    const stop = new AbortController()
    const ana = { id: 500, first_name: 'Ana' }
    const updates = [
      {
        update_id: 20,
        message_reaction: {
          chat: { id: 500, type: 'private' },
          message_id: 30,
          user: ana,
          date: 1,
          old_reaction: [{ type: 'emoji', emoji: '👀' }],
          new_reaction: [
            { type: 'emoji', emoji: '👀' },
            { type: 'emoji', emoji: '👍' },
          ],
        },
      },
      // Taking a reaction away is not an answer.
      {
        update_id: 21,
        message_reaction: {
          chat: { id: 500, type: 'private' },
          message_id: 30,
          user: ana,
          date: 1,
          old_reaction: [{ type: 'emoji', emoji: '👍' }],
          new_reaction: [],
        },
      },
      {
        update_id: 22,
        edited_message: {
          message_id: 31,
          from: ana,
          chat: { id: 500, type: 'private', first_name: 'Ana' },
          date: 1_800_000_000,
          text: 'deploy preview',
        },
      },
    ]
    const { calls, request } = fakeTelegram({ getMe: ME }, updates, stop)
    const transport = new TelegramTransport('123:secret', request)
    const events: IncomingEvent[] = []
    await transport.listen((event) => events.push(event), stop.signal)
    expect(events).toEqual([
      {
        kind: 'reaction',
        reaction: { conversationId: '500', messageId: '30', sender: { id: '500', name: 'Ana' }, emoji: '👍' },
      },
      {
        kind: 'edited',
        message: {
          id: '31',
          conversation: { id: '500', kind: 'direct', name: 'Ana' },
          sender: { id: '500', name: 'Ana' },
          text: 'deploy preview',
          at: 1_800_000_000_000,
          mentionsBot: false,
        },
      },
    ])
    expect(calls.find((c) => c.method === 'getUpdates')!.body.allowed_updates).toEqual([
      'message',
      'edited_message',
      'message_reaction',
      'callback_query',
    ])
  })

  it('sends text with its styles beside it, quoting the message, with buttons, in parts under the limit', async () => {
    const { calls, request } = fakeTelegram({ sendMessage: { message_id: 1 } })
    const transport = new TelegramTransport('123:secret', request)
    await transport.send('500', 'Hello *there*', { replyTo: '7', choices: [{ label: 'Run it', data: 'run:1' }] })
    expect(calls[0]).toEqual({
      method: 'sendMessage',
      body: {
        chat_id: '500',
        text: 'Hello there',
        entities: [{ type: 'italic', offset: 6, length: 5 }],
        link_preview_options: { is_disabled: true },
        reply_parameters: { message_id: 7, allow_sending_without_reply: true },
        reply_markup: { inline_keyboard: [[{ text: 'Run it', callback_data: 'run:1' }]] },
      },
    })
    calls.length = 0
    await transport.send('500', `${'a'.repeat(3000)}\n${'b'.repeat(3000)}`)
    expect(calls.map((call) => call.body.text)).toEqual(['a'.repeat(3000), 'b'.repeat(3000)])
  })

  it('sets and clears its status reaction with Telegram’s own emoji', async () => {
    const { calls, request } = fakeTelegram({})
    const transport = new TelegramTransport('123:secret', request)
    await transport.mark('500', '7', 'working')
    await transport.mark('500', '7', null)
    expect(calls.map((c) => c.body.reaction)).toEqual([[{ type: 'emoji', emoji: '👀' }], []])
  })

  it('says what to do about a refused token without repeating it', async () => {
    const { request } = fakeTelegram({
      getMe: Response.json({ ok: false, error_code: 401, description: 'Unauthorized' }, { status: 401 }),
    })
    const failure = await new TelegramTransport('123:secret', request).connect().catch((error: Error) => error)
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toMatch(/BotFather/)
    expect((failure as Error).message).not.toContain('secret')
  })
  it('sends into a forum topic', async () => {
    const send = fakeTelegram({ sendMessage: { message_id: 7 } })
    await new TelegramTransport('t', send.request).send('-1001234', 'Half done.', { replyTo: '5', thread: '42' })
    expect(send.calls[0]!.body).toMatchObject({ chat_id: '-1001234', message_thread_id: 42 })
  })

  it('sends silently when asked, buzzing once for a reply in parts', async () => {
    const { calls, request } = fakeTelegram({ sendMessage: { message_id: 1 } })
    const transport = new TelegramTransport('t', request)
    const long = 'x'.repeat(5000)
    const silent = () => calls.splice(0).map((call) => call.body.disable_notification ?? false)
    await transport.send('500', long, { notify: 'once' })
    expect(silent()).toEqual([true, false])
    await transport.send('500', long, { notify: 'never' })
    expect(silent()).toEqual([true, true])
    await transport.send('500', long)
    expect(silent()).toEqual([false, false])
  })

  it('uploads a picture to the chat, silently when asked', async () => {
    const { calls, request } = fakeTelegram({})
    const data = Buffer.from('png')
    await new TelegramTransport('t', request).sendFiles(
      '600',
      [{ name: 'shot.png', mime: 'image/png', data, caption: 'After' }],
      { thread: '7', notify: 'never' },
    )
    expect(calls).toMatchObject([
      {
        method: 'sendPhoto',
        body: { chat_id: '600', caption: 'After', message_thread_id: '7', disable_notification: 'true' },
      },
    ])
    expect((calls[0]!.body.photo as File).name).toBe('shot.png')
  })

  it('sends each kind of file its own way, and pictures together as an album that quotes the message', async () => {
    const { calls, request } = fakeTelegram({})
    const transport = new TelegramTransport('t', request)
    const file = (name: string, mime: string) => ({ name, mime, data: Buffer.from('x') })
    for (const [name, mime] of [
      ['report.pdf', 'application/pdf'],
      ['loop.gif', 'image/gif'],
      ['song.mp3', 'audio/mpeg'],
      ['clip.mp4', 'video/mp4'],
    ] as const)
      await transport.sendFiles('600', [file(name, mime)])
    expect(calls.map((call) => call.method)).toEqual(['sendDocument', 'sendDocument', 'sendAudio', 'sendVideo'])
    expect((calls[0]!.body.document as File).name).toBe('report.pdf')
    await transport.sendFiles(
      '600',
      [{ ...file('a.png', 'image/png'), caption: '**One**' }, file('b.jpg', 'image/jpeg')],
      { replyTo: '12' },
    )
    expect(calls[4]!.method).toBe('sendMediaGroup')
    expect(JSON.parse(calls[4]!.body.media as string)).toEqual([
      {
        type: 'photo',
        media: 'attach://file0',
        caption: 'One',
        caption_entities: [{ type: 'bold', offset: 0, length: 3 }],
      },
      { type: 'photo', media: 'attach://file1' },
    ])
    expect(JSON.parse(calls[4]!.body.reply_parameters as string)).toMatchObject({ message_id: 12 })
    expect((calls[4]!.body.file1 as File).name).toBe('b.jpg')
  })

  it('sends a picture Telegram won’t show as a file, and says when the group allows no files', async () => {
    const methods: string[] = []
    const refusing = (description: string) =>
      (async (url: string | URL | Request) => {
        methods.push(String(url).split('/').at(-1)!)
        return methods.at(-1) === 'sendPhoto'
          ? Response.json({ ok: false, error_code: 400, description }, { status: 400 })
          : Response.json({ ok: true, result: {} })
      }) as typeof fetch
    const picture = [{ name: 'tall.png', mime: 'image/png', data: Buffer.from('x') }]
    await new TelegramTransport('t', refusing('Bad Request: PHOTO_INVALID_DIMENSIONS')).sendFiles('600', picture)
    expect(methods).toEqual(['sendPhoto', 'sendDocument'])
    methods.length = 0
    await expect(
      new TelegramTransport('t', refusing('Bad Request: not enough rights to send photos to the chat')).sendFiles(
        '600',
        picture,
      ),
    ).rejects.toMatchObject({ fix: expect.stringContaining('allow members to send media') })
    expect(methods).toEqual(['sendPhoto'])
  })

  it('sends bold as entities, so no asterisk shows and nothing is parsed', async () => {
    const { calls, request } = fakeTelegram({ sendMessage: { message_id: 1 } })
    const transport = new TelegramTransport('123:secret', request)
    await transport.send('500', 'Itu **10 Des**: <b> & _x_')
    expect(calls[0]!.body).toMatchObject({
      text: 'Itu 10 Des: <b> & x',
      entities: [
        { type: 'bold', offset: 4, length: 6 },
        { type: 'italic', offset: 18, length: 1 },
      ],
    })
    expect(calls[0]!.body).not.toHaveProperty('parse_mode')
    await transport.edit('500', '1', '**Done**')
    expect(calls[1]!.body).toMatchObject({ text: 'Done', entities: [{ type: 'bold', offset: 0, length: 4 }] })
    await transport.sendFiles('500', [
      { name: 'a.png', mime: 'image/png', data: Buffer.from('png'), caption: '**After**' },
    ])
    expect(calls[2]!.body).toMatchObject({
      caption: 'After',
      caption_entities: JSON.stringify([{ type: 'bold', offset: 0, length: 5 }]),
    })
  })
})
