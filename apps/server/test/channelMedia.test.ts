import { describe, expect, it } from 'vitest'
import { DiscordTransport, type SocketFactory } from '../src/connectors/channels/discord'
import { MediaError } from '../src/connectors/channels/media'
import { SlackTransport } from '../src/connectors/channels/slack'
import { TelegramTransport } from '../src/connectors/channels/telegram'
import type { IncomingEvent, IncomingMessage } from '../src/connectors/channels/transport'
import {
  WhatsAppTransport,
  type WhatsAppConnection,
  type WhatsAppLink,
  type WhatsAppMessage,
} from '../src/connectors/channels/whatsapp'

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const messages = (events: IncomingEvent[]): IncomingMessage[] =>
  events.flatMap((event) => (event.kind === 'message' ? [event.message] : []))
const bytes = async (message: IncomingMessage, index = 0) =>
  (await message.media![index]!.download(10 * 1024 * 1024)).toString()

describe('Telegram media', () => {
  const ME = { id: 99, is_bot: true, first_name: 'Ramu', username: 'ramu_bot' }
  const from = { id: 500, first_name: 'Ana' }
  const chat = { id: 500, type: 'private', first_name: 'Ana' }

  function run(updates: unknown[], files: Record<string, string | Response> = {}, albumMs = 5) {
    const urls: string[] = []
    const stop = new AbortController()
    let polled = false
    const request = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url)
      urls.push(target)
      if (target.includes('/file/bot')) {
        const file = files[target.split('/file/bot123:secret/')[1]!]
        return file instanceof Response ? file : new Response(file ?? 'x')
      }
      const method = target.split('/').at(-1)!
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, string>
      if (method === 'getMe') return Response.json({ ok: true, result: ME })
      if (method === 'getUpdates') {
        if (polled) stop.abort()
        const batch = polled ? [] : updates
        polled = true
        return Response.json({ ok: true, result: batch })
      }
      if (method === 'getFile')
        return body.file_id === 'huge'
          ? Response.json({ ok: false, error_code: 400, description: 'Bad Request: file is too big' })
          : Response.json({ ok: true, result: { file_path: `files/${body.file_id}` } })
      return Response.json({ ok: true, result: true })
    }) as typeof fetch
    const transport = new TelegramTransport('123:secret', request, albumMs)
    const events: IncomingEvent[] = []
    const done = transport.listen((event) => events.push(event), stop.signal).then(() => tick(albumMs * 3))
    return { events, done, urls }
  }

  const update = (id: number, over: Record<string, unknown>) => ({
    update_id: id,
    message: { message_id: id, from, chat, date: 1_800_000_000, ...over },
  })

  it('downloads the largest size of a photo with its caption, using the bot token only on Telegram', async () => {
    const { events, done, urls } = run(
      [
        update(1, {
          caption: 'work on lmesh based on this',
          photo: [
            { file_id: 'small', file_size: 10 },
            { file_id: 'large', file_size: 20 },
          ],
        }),
      ],
      { 'files/large': 'big picture' },
    )
    await done
    const [message] = messages(events)
    expect(message!.text).toBe('work on lmesh based on this')
    expect(message!.media).toMatchObject([{ kind: 'image', name: 'photo.jpg', mime: 'image/jpeg' }])
    expect(await bytes(message!)).toBe('big picture')
    expect(urls.some((url) => url.startsWith('https://api.telegram.org/file/bot123:secret/files/large'))).toBe(true)
  })

  it('reads documents, voice notes, locations, contacts and forwards, and keeps text-less messages', async () => {
    const { events, done } = run([
      update(1, { document: { file_id: 'd', file_name: 'report.pdf', mime_type: 'application/pdf', file_size: 5 } }),
      update(2, { voice: { file_id: 'v', duration: 7, mime_type: 'audio/ogg' } }),
      update(3, { location: { latitude: 1.5, longitude: 2.5 } }),
      update(4, { contact: { first_name: 'Budi', phone_number: '+62811' } }),
      update(5, { text: 'look', forward_origin: { type: 'user', sender_user: { id: 7, first_name: 'Citra' } } }),
      update(6, { sticker: { file_id: 's', is_animated: true, emoji: '😀' } }),
    ])
    await done
    const [doc, voice, location, contact, forwarded, sticker] = messages(events)
    expect(doc!.media).toMatchObject([{ kind: 'file', name: 'report.pdf', mime: 'application/pdf', size: 5 }])
    expect(voice!.media).toMatchObject([{ kind: 'voice', name: 'voice.ogg', seconds: 7 }])
    expect(location!.notes).toEqual(['Shared location: 1.5, 2.5'])
    expect(contact!.notes).toEqual(['Shared contact: Budi +62811'])
    expect(forwarded!.notes).toEqual(['Forwarded from Citra'])
    expect(sticker!.notes?.[0]).toContain('Sticker')
  })

  it('makes one message of an album, with its caption and every picture in order', async () => {
    const { events, done } = run([
      update(1, { media_group_id: 'g', photo: [{ file_id: 'p1' }] }),
      update(2, { media_group_id: 'g', caption: 'all of these', photo: [{ file_id: 'p2' }] }),
      update(3, { media_group_id: 'g', photo: [{ file_id: 'p3' }] }),
    ])
    await done
    const found = messages(events)
    expect(found).toHaveLength(1)
    expect(found[0]!.id).toBe('1')
    expect(found[0]!.text).toBe('all of these')
    expect(await Promise.all(found[0]!.media!.map((_, index) => bytes(found[0]!, index)))).toHaveLength(3)
  })

  it('carries the picture of the message a reply answers, marked as quoted', async () => {
    const { events, done } = run([
      update(1, {
        text: 'what does this say?',
        reply_to_message: {
          message_id: 0,
          from: { id: 600, first_name: 'Budi' },
          chat,
          date: 1,
          photo: [{ file_id: 'old' }],
        },
      }),
    ])
    await done
    const [message] = messages(events)
    expect(message!.media).toMatchObject([{ kind: 'image', quoted: true }])
    expect(message!.replyTo!.text).toBe('[image]')
  })

  it('brings the picture of Ramu’s own message, and the part of a message that was picked', async () => {
    const { events, done } = run([
      update(1, {
        text: 'crop this one',
        reply_to_message: {
          message_id: 0,
          from: ME,
          chat,
          date: 1,
          caption: 'The chart',
          photo: [{ file_id: 'mine' }],
        },
      }),
      update(2, {
        text: 'why?',
        reply_to_message: { message_id: 0, from: ME, chat, date: 1, text: 'Two tests are slow. One is flaky.' },
        quote: { text: 'One is flaky.', position: 20, is_manual: true },
      }),
      update(3, {
        text: 'and?',
        reply_to_message: { message_id: 0, from: ME, chat, date: 1, text: 'Two tests are slow.' },
        quote: { text: 'Two tests', position: 0 },
      }),
    ])
    await done
    const [picture, picked, whole] = messages(events)
    expect(picture!.media).toMatchObject([{ kind: 'image', quoted: true }])
    expect(picture!.replyTo).toMatchObject({ fromBot: true, text: 'The chart' })
    expect(picked!.replyTo).toMatchObject({ text: 'Two tests are slow. One is flaky.', part: 'One is flaky.' })
    expect(whole!.replyTo).not.toHaveProperty('part')
  })

  it('explains a file past the 20 MB bots may fetch, without the token', async () => {
    const { events, done } = run([update(1, { document: { file_id: 'huge', file_name: 'movie.mp4' } })])
    await done
    const error = await messages(events)[0]!
      .media![0]!.download(100 * 1024 * 1024)
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MediaError)
    expect((error as Error).message).toBe('Telegram only lets a bot download files up to 20 MB')
    expect((error as Error).message).not.toContain('secret')
  })
})

describe('Discord media', () => {
  const ME = { id: '99', username: 'ramu', bot: true }

  class Gateway {
    private listeners = new Map<string, ((event: unknown) => void)[]>()
    factory: SocketFactory = () => {
      queueMicrotask(() => this.frame({ op: 10, d: { heartbeat_interval: 60_000 } }))
      return {
        send: () => {},
        close: () => {},
        addEventListener: (type: string, listener: (event: unknown) => void) =>
          this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]),
      } as unknown as ReturnType<SocketFactory>
    }
    frame(frame: unknown) {
      for (const listener of this.listeners.get('message') ?? []) listener({ data: JSON.stringify(frame) })
    }
  }

  async function listening(files: Record<string, Response | string> = {}) {
    const urls: { url: string; auth: string | null }[] = []
    const request = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url)
      urls.push({ url: target, auth: new Headers(init?.headers).get('authorization') })
      if (target.endsWith('/users/@me')) return Response.json(ME)
      if (target.endsWith('/gateway/bot')) return Response.json({ url: 'wss://gateway.test' })
      const file = files[target]
      return file instanceof Response ? file : new Response(file ?? 'x')
    }) as typeof fetch
    const gateway = new Gateway()
    const transport = new DiscordTransport('bot-secret', request, gateway.factory)
    const events: IncomingEvent[] = []
    const stop = new AbortController()
    void transport.listen((event) => events.push(event), stop.signal).catch(() => {})
    await tick(5)
    return { gateway, events, urls, stop }
  }

  const create = (over: Record<string, unknown>) => ({
    op: 0,
    s: 1,
    t: 'MESSAGE_CREATE',
    d: {
      id: '1',
      channel_id: '300',
      author: { id: '500', username: 'ana' },
      content: '',
      timestamp: '2026-12-17T00:00:00Z',
      ...over,
    },
  })

  it('reads an attachment with its caption and fetches it from Discord’s CDN with no token', async () => {
    const url = 'https://cdn.discordapp.com/attachments/1/2/shot.png'
    const { gateway, events, urls, stop } = await listening({ [url]: 'png bytes' })
    gateway.frame(
      create({
        content: 'work on lmesh based on this',
        attachments: [{ id: 'a', filename: 'shot.png', content_type: 'image/png', size: 9, url }],
      }),
    )
    await tick(5)
    const [message] = messages(events)
    expect(message!.text).toBe('work on lmesh based on this')
    expect(message!.media).toMatchObject([{ kind: 'image', name: 'shot.png', mime: 'image/png', size: 9 }])
    expect(await bytes(message!)).toBe('png bytes')
    expect(urls.find((entry) => entry.url === url)!.auth).toBeNull()
    stop.abort()
  })

  it('reads a voice message, a sticker and a forwarded message with its files', async () => {
    const { gateway, events, stop } = await listening()
    const cdn = (name: string) => `https://cdn.discordapp.com/attachments/1/2/${name}`
    gateway.frame(
      create({
        id: '1',
        attachments: [
          {
            id: 'v',
            filename: 'voice-message.ogg',
            content_type: 'audio/ogg',
            url: cdn('v.ogg'),
            duration_secs: 6.4,
            flags: 8192,
          },
        ],
      }),
    )
    gateway.frame(create({ id: '2', sticker_items: [{ id: 's', name: 'Wave', format_type: 1 }] }))
    gateway.frame(
      create({
        id: '3',
        message_reference: { type: 1 },
        message_snapshots: [
          {
            message: {
              content: 'the original words',
              attachments: [{ id: 'f', filename: 'plan.pdf', content_type: 'application/pdf', url: cdn('plan.pdf') }],
            },
          },
        ],
      }),
    )
    await tick(5)
    const [voice, sticker, forwarded] = messages(events)
    expect(voice!.media).toMatchObject([{ kind: 'voice', seconds: 6 }])
    expect(sticker!.notes).toEqual(['Sticker: Wave'])
    expect(forwarded!.notes).toEqual(['Forwarded message: the original words'])
    expect(forwarded!.media).toMatchObject([{ kind: 'file', name: 'plan.pdf' }])
    stop.abort()
  })

  it('brings the picture of Ramu’s own message that a reply answers', async () => {
    const { gateway, events, stop } = await listening()
    const url = 'https://cdn.discordapp.com/attachments/1/2/chart.png'
    gateway.frame(
      create({
        content: 'crop this one',
        referenced_message: {
          id: '0',
          channel_id: '300',
          author: ME,
          content: '',
          timestamp: '2026-12-17T00:00:00Z',
          attachments: [{ id: 'a', filename: 'chart.png', content_type: 'image/png', url }],
        },
      }),
    )
    await tick(5)
    const [message] = messages(events)
    expect(message!.media).toMatchObject([{ kind: 'image', name: 'chart.png', quoted: true }])
    expect(message!.replyTo).toMatchObject({ fromBot: true, text: '[image]' })
    stop.abort()
  })

  it('does not fetch from a host that is not Discord’s, and does not mistake a file added later for an edit', async () => {
    const { gateway, events, stop } = await listening()
    gateway.frame(
      create({ content: 'x', attachments: [{ id: 'a', filename: 'a.png', url: 'https://evil.example/a.png' }] }),
    )
    gateway.frame({
      ...create({ attachments: [{ id: 'b', filename: 'b.png', url: 'https://cdn.discordapp.com/b.png' }] }),
      t: 'MESSAGE_UPDATE',
    })
    await tick(5)
    expect(events.filter((event) => event.kind === 'edited')).toHaveLength(0)
    await expect(messages(events)[0]!.media![0]!.download(1024)).rejects.toThrow(/does not fetch files from/)
    stop.abort()
  })
})

describe('Slack media', () => {
  const ANSWERS: Record<string, unknown> = {
    'auth.test': { ok: true, user_id: 'UBOT', user: 'ramu', team_id: 'T1', bot_id: 'B1' },
    'bots.info': { ok: true, bot: { app_id: 'A1' } },
    'apps.connections.open': { ok: true, url: 'wss://wss.slack.test/link' },
    'users.info': { ok: true, user: { name: 'budi', profile: { display_name: 'Budi' } } },
    'conversations.info': { ok: true, channel: { name: 'team' } },
  }

  async function listening(files: Record<string, Response> = {}, extra: Record<string, unknown> = {}) {
    const fetched: { url: string; auth: string | null }[] = []
    const request = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url)
      if (target.startsWith('https://slack.com/api/')) {
        const method = target.replace('https://slack.com/api/', '')
        return Response.json(extra[method] ?? ANSWERS[method] ?? { ok: true })
      }
      fetched.push({ url: target, auth: new Headers(init?.headers).get('authorization') })
      return files[target] ?? new Response('x')
    }) as typeof fetch
    const listeners = new Map<string, ((event: unknown) => void)[]>()
    const socket: SocketFactory = () =>
      ({
        send: () => {},
        close: () => {},
        addEventListener: (type: string, listener: (event: unknown) => void) =>
          listeners.set(type, [...(listeners.get(type) ?? []), listener]),
      }) as unknown as ReturnType<SocketFactory>
    const transport = new SlackTransport('xoxb-bot', 'xapp-app', request, socket)
    const events: IncomingEvent[] = []
    const stop = new AbortController()
    void transport.listen((event) => events.push(event), stop.signal)
    await tick(5)
    const send = (event: unknown) => {
      for (const listener of listeners.get('message') ?? [])
        listener({ data: JSON.stringify({ envelope_id: 'e', type: 'events_api', payload: { event } }) })
    }
    return { events, fetched, send, stop }
  }

  const event = (over: Record<string, unknown>) => ({
    type: 'message',
    subtype: 'file_share',
    channel: 'D1',
    channel_type: 'im',
    user: 'U1',
    ts: '1800000000.000100',
    text: '',
    ...over,
  })

  it('reads a shared file even with no text, fetching it with the bot token from Slack only', async () => {
    const url = 'https://files.slack.com/files-pri/T1-F1/shot.png'
    const { events, fetched, send, stop } = await listening({ [url]: new Response('png bytes') })
    send(
      event({
        text: 'work on lmesh based on this',
        files: [{ id: 'F1', name: 'shot.png', mimetype: 'image/png', size: 9, url_private_download: url }],
      }),
    )
    send(
      event({
        ts: '1800000000.000200',
        files: [{ id: 'F2', name: 'notes.pdf', mimetype: 'application/pdf', url_private_download: url }],
      }),
    )
    await tick(10)
    const [first, second] = messages(events)
    expect(first!.text).toBe('work on lmesh based on this')
    expect(first!.media).toMatchObject([{ kind: 'image', name: 'shot.png' }])
    expect(second!.text).toBe('')
    expect(await bytes(first!)).toBe('png bytes')
    expect(fetched[0]).toEqual({ url, auth: 'Bearer xoxb-bot' })
    stop.abort()
  })

  it('asks for the files:read permission when Slack answers with a sign-in page instead of the file', async () => {
    const url = 'https://files.slack.com/files-pri/T1-F1/shot.png'
    const { events, send, stop } = await listening({
      [url]: new Response('<html>sign in</html>', { headers: { 'content-type': 'text/html' } }),
    })
    send(event({ files: [{ id: 'F1', name: 'shot.png', mimetype: 'image/png', url_private_download: url }] }))
    await tick(10)
    const error = await messages(events)[0]!
      .media![0]!.download(1024)
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MediaError)
    expect((error as MediaError).fix).toContain('files:read')
    stop.abort()
  })

  it('never sends the token to a host that is not Slack’s, and reads forwarded messages and deleted files', async () => {
    const { events, fetched, send, stop } = await listening()
    send(
      event({
        text: 'fyi',
        files: [
          { id: 'F1', name: 'a.png', mimetype: 'image/png', url_private_download: 'https://evil.example/a.png' },
          { id: 'F2', mode: 'tombstone' },
        ],
        attachments: [
          { is_share: true, author_name: 'Citra', text: 'original words' },
          { is_msg_unfurl: false, fallback: 'a link preview' },
        ],
      }),
    )
    await tick(10)
    const [message] = messages(events)
    await expect(message!.media![0]!.download(1024)).rejects.toThrow(/no address Ramu may fetch/)
    expect(fetched).toHaveLength(0)
    expect(message!.notes).toEqual([
      'A file was shared here and has been deleted',
      'Forwarded message from Citra: original words',
    ])
    stop.abort()
  })

  it('looks a file up with files.info when the event holds no address, and names a missing scope', async () => {
    const url = 'https://files.slack.com/files-pri/T1-F1/shot.png'
    const { events, send, stop } = await listening(
      { [url]: new Response('png bytes') },
      { 'files.info': { ok: true, file: { id: 'F1', url_private_download: url } } },
    )
    send(event({ files: [{ id: 'F1', name: 'shot.png', mimetype: 'image/png', file_access: 'check_file_info' }] }))
    await tick(10)
    expect(await bytes(messages(events)[0]!)).toBe('png bytes')
    stop.abort()

    const missing = await listening({}, { 'files.info': { ok: false, error: 'missing_scope', needed: 'files:read' } })
    missing.send(event({ files: [{ id: 'F1', name: 'shot.png', file_access: 'check_file_info' }] }))
    await tick(10)
    await expect(messages(missing.events)[0]!.media![0]!.download(1024)).rejects.toThrow(/files:read/)
    missing.stop.abort()
  })
})

describe('WhatsApp media', () => {
  class Link implements WhatsAppLink {
    downloaded: WhatsAppMessage[] = []
    private messageListener: ((messages: WhatsAppMessage[]) => void) | null = null
    me = () => ({ id: '6281100000000:4@s.whatsapp.net' })
    onConnection(listener: (update: WhatsAppConnection) => void) {
      setTimeout(() => listener({ state: 'open' }), 0)
    }
    onMessages(listener: (messages: WhatsAppMessage[]) => void) {
      this.messageListener = listener
    }
    async download(message: WhatsAppMessage) {
      this.downloaded.push(message)
      if (message.message?.documentMessage?.fileName === 'gone.pdf') throw new Error('expired')
      return Buffer.from(`file of ${message.key.id}`)
    }
    async sendText() {
      return undefined
    }
    async sendFile() {}
    async openAlbum() {
      return undefined
    }
    async editText() {}
    async react() {}
    async groupName() {
      return 'Team'
    }
    async groups() {
      return []
    }
    async logout() {}
    close() {}
    receive(...messages: WhatsAppMessage[]) {
      this.messageListener?.(messages)
    }
  }

  async function listening(albumMs = 5) {
    const link = new Link()
    const transport = new WhatsAppTransport(
      '/tmp/unused-whatsapp',
      () => {},
      () => 'en',
      async () => link,
      0,
      albumMs,
    )
    const events: IncomingEvent[] = []
    const stop = new AbortController()
    void transport.listen((event) => events.push(event), stop.signal)
    await tick(5)
    return { link, events, stop }
  }

  const incoming = (
    id: string,
    message: WhatsAppMessage['message'],
    key: Partial<WhatsAppMessage['key']> = {},
  ): WhatsAppMessage => ({
    key: { remoteJid: '6281200000000@s.whatsapp.net', id, fromMe: false, ...key },
    messageTimestamp: 1764936000,
    pushName: 'Ana',
    message,
  })

  it('reads a picture with its caption, as in the report: “work on lmesh based on this”', async () => {
    const { link, events, stop } = await listening()
    link.receive(
      incoming('M1', {
        imageMessage: { caption: 'work on lmesh based on this', mimetype: 'image/jpeg', fileLength: 2048 },
      }),
    )
    await tick(20)
    const [message] = messages(events)
    expect(message!.text).toBe('work on lmesh based on this')
    expect(message!.media).toMatchObject([{ kind: 'image', name: 'image.jpg', mime: 'image/jpeg', size: 2048 }])
    expect(await bytes(message!)).toBe('file of M1')
    stop.abort()
  })

  it('reads a voice note, a document, a sticker, a location, a contact and a forward', async () => {
    const { link, events, stop } = await listening()
    link.receive(
      incoming('M1', { audioMessage: { ptt: true, seconds: 9, mimetype: 'audio/ogg; codecs=opus' } }),
      incoming('M2', { documentMessage: { fileName: 'plan.pdf', mimetype: 'application/pdf' } }),
      incoming('M3', { stickerMessage: { mimetype: 'image/webp' } }),
      incoming('M4', { locationMessage: { degreesLatitude: 1.5, degreesLongitude: 2.5, name: 'Cafe' } }),
      incoming('M5', { contactMessage: { displayName: 'Budi' } }),
      incoming('M6', { extendedTextMessage: { text: 'look', contextInfo: { isForwarded: true } } }),
      incoming('M7', { ephemeralMessage: { message: { conversation: 'a disappearing hello' } } }),
      incoming('M8', {
        documentWithCaptionMessage: { message: { documentMessage: { fileName: 'a.pdf', caption: 'see' } } },
      }),
    )
    await tick(30)
    const found = messages(events)
    expect(found).toHaveLength(8)
    expect(found[0]!.media).toMatchObject([{ kind: 'voice', name: 'voice-note.ogg', seconds: 9 }])
    expect(found[1]!.media).toMatchObject([{ kind: 'file', name: 'plan.pdf' }])
    expect(found[2]!.media).toMatchObject([{ kind: 'sticker', name: 'sticker.webp' }])
    expect(found[3]!.notes).toEqual(['Shared location: 1.5, 2.5 (Cafe)'])
    expect(found[4]!.notes).toEqual(['Shared contact: Budi'])
    expect(found[5]!.notes).toEqual(['Forwarded message'])
    expect(found[6]!.text).toBe('a disappearing hello')
    expect(found[7]).toMatchObject({ text: 'see', media: [{ name: 'a.pdf' }] })
    stop.abort()
  })

  it('makes one message of pictures sent together, with the caption and the first id', async () => {
    const { link, events, stop } = await listening(20)
    link.receive(incoming('A1', { imageMessage: { mimetype: 'image/jpeg' } }))
    link.receive(incoming('A2', { imageMessage: { mimetype: 'image/jpeg', caption: 'the whole set' } }))
    link.receive(incoming('A3', { albumMessage: { expectedImageCount: 3 } } as never))
    await tick(60)
    const found = messages(events)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ id: 'A1', text: 'the whole set' })
    expect(found[0]!.media).toHaveLength(2)
    stop.abort()
  })

  it('names a file that expired, one that is too big, and a message type it cannot read', async () => {
    const { link, events, stop } = await listening()
    link.receive(
      incoming('M1', { documentMessage: { fileName: 'gone.pdf' } }),
      incoming('M2', { documentMessage: { fileName: 'huge.zip', fileLength: 50 * 1024 * 1024 } }),
      incoming('M3', { pollUpdateMessage: { vote: 1 } } as never),
    )
    await tick(30)
    const [gone, huge, odd] = messages(events)
    await expect(gone!.media![0]!.download(1024)).rejects.toThrow(/expired/)
    await expect(huge!.media![0]!.download(1024)).rejects.toThrow(/larger than/)
    expect(odd!.notes).toEqual(["A WhatsApp message of a type Ramu can't read yet (pollUpdate)"])
    stop.abort()
  })

  it('carries the picture of the message a reply quotes', async () => {
    const { link, events, stop } = await listening()
    link.receive(
      incoming('M1', {
        extendedTextMessage: {
          text: 'what is this?',
          contextInfo: {
            stanzaId: 'OLD',
            participant: '6281300000000@s.whatsapp.net',
            quotedMessage: { imageMessage: { mimetype: 'image/png' } },
          },
        },
      }),
    )
    await tick(30)
    const [message] = messages(events)
    expect(message!.media).toMatchObject([{ kind: 'image', quoted: true, name: 'image.png' }])
    expect(message!.replyTo!.text).toBe('[image]')
    expect(await bytes(message!)).toBe('file of OLD')
    stop.abort()
  })

  it('says a location, contact or poll is in the message a reply quotes', async () => {
    const { link, events, stop } = await listening()
    const quoting = (id: string, quotedMessage: WhatsAppMessage['message']) =>
      incoming(id, {
        extendedTextMessage: {
          text: 'this one?',
          contextInfo: { stanzaId: `${id}-old`, participant: '6281300000000@s.whatsapp.net', quotedMessage },
        },
      })
    link.receive(
      quoting('M1', { locationMessage: { degreesLatitude: 1.5, degreesLongitude: 2.5, name: 'Cafe' } }),
      quoting('M2', { contactMessage: { displayName: 'Budi' } }),
      quoting('M3', {
        pollCreationMessage: { name: 'Lunch?', options: [{ optionName: 'Yes' }, { optionName: 'No' }] },
      }),
    )
    await tick(30)
    const said = ['Shared location: 1.5, 2.5 (Cafe)', 'Shared contact: Budi', 'Poll: Lunch? (Yes / No)']
    const found = messages(events)
    expect(found.map((message) => message.replyTo!.text)).toEqual(said)
    expect(found.map((message) => message.notes)).toEqual(said.map((line) => [`In the message it replies to: ${line}`]))
    stop.abort()
  })
})
