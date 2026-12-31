import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChannelFile, IncomingEvent } from '../src/connectors/channels/transport'
import {
  newMessages,
  WhatsAppTransport,
  type WhatsAppConnection,
  type WhatsAppGroup,
  type WhatsAppLink,
  type WhatsAppMessage,
} from '../src/connectors/channels/whatsapp'

const ME = { id: '6281100000000:4@s.whatsapp.net', lid: '99887766:4@lid' }

/** Stands in for Baileys: the test plays WhatsApp's side and reads what the transport sent. */
class FakeLink implements WhatsAppLink {
  sent: { jid: string; text: string; quoted?: string }[] = []
  edits: { jid: string; id: string; text: string }[] = []
  reactions: { jid: string; key: WhatsAppMessage['key']; emoji: string }[] = []
  loggedOut = false
  closed = false
  private connection: ((update: WhatsAppConnection) => void) | null = null
  private messages: ((messages: WhatsAppMessage[]) => void) | null = null
  constructor(private readonly user: typeof ME | undefined = ME) {}
  me() {
    return this.user
  }
  onConnection(listener: (update: WhatsAppConnection) => void) {
    this.connection = listener
  }
  onMessages(listener: (messages: WhatsAppMessage[]) => void) {
    this.messages = listener
  }
  files: { jid: string; file: ChannelFile; quoted?: string; album?: string }[] = []
  async sendFile(
    jid: string,
    file: ChannelFile,
    { quoted, album }: { quoted?: WhatsAppMessage; album?: WhatsAppMessage['key'] } = {},
  ) {
    this.files.push({
      jid,
      file,
      ...(quoted?.key.id ? { quoted: quoted.key.id } : {}),
      ...(album?.id ? { album: album.id } : {}),
    })
  }
  albums: number[] = []
  async openAlbum(_jid: string, pictures: number) {
    this.albums.push(pictures)
    return { id: `A${this.albums.length}` }
  }
  async download(): Promise<Buffer> {
    return Buffer.from('bytes')
  }
  async sendText(jid: string, text: string, quoted?: WhatsAppMessage) {
    this.sent.push({ jid, text, ...(quoted?.key.id ? { quoted: quoted.key.id } : {}) })
    return `S${this.sent.length}`
  }
  async editText(jid: string, id: string, text: string) {
    this.edits.push({ jid, id, text })
  }
  async react(jid: string, key: WhatsAppMessage['key'], emoji: string) {
    this.reactions.push({ jid, key, emoji })
  }
  presence: string[] = []
  async typing(jid: string) {
    this.presence.push(`composing ${jid}`)
  }
  async stopTyping(jid: string) {
    this.presence.push(`paused ${jid}`)
  }
  async groupName() {
    return 'Team'
  }
  joined: WhatsAppGroup[] = []
  async groups() {
    return this.joined
  }
  async logout() {
    this.loggedOut = true
  }
  close() {
    this.closed = true
  }
  update(update: WhatsAppConnection) {
    this.connection?.(update)
  }
  receive(...messages: WhatsAppMessage[]) {
    this.messages?.(messages)
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function setup(links: FakeLink[]) {
  const root = mkdtempSync(join(tmpdir(), 'ramu-whatsapp-'))
  dirs.push(root)
  const authDir = join(root, 'auth')
  mkdirSync(authDir)
  writeFileSync(join(authDir, 'creds.json'), '{}')
  const codes: (string | null)[] = []
  const opened: FakeLink[] = []
  const transport = new WhatsAppTransport(
    authDir,
    (qr) => codes.push(qr),
    () => 'en',
    async () => {
      const link = links[opened.length]!
      opened.push(link)
      // Baileys reports the connection only after the socket is made and its listeners are on.
      setTimeout(() => script.get(link)?.(link), 0)
      return link
    },
    0,
  )
  const script = new Map<FakeLink, (link: FakeLink) => void>()
  return { transport, codes, opened, authDir, script }
}

/** Links the transport and starts listening; returns the link and what it heard. */
async function listening() {
  const link = new FakeLink()
  const context = setup([link])
  context.script.set(link, (l) => l.update({ state: 'open' }))
  const events: IncomingEvent[] = []
  const stop = new AbortController()
  const done = context.transport.listen((event) => events.push(event), stop.signal)
  await tick()
  return { ...context, link, events, stop, done }
}

const text = (
  over: Partial<WhatsAppMessage['key']>,
  body: WhatsAppMessage['message'],
  extra = {},
): WhatsAppMessage => ({
  key: { remoteJid: '6281200000000@s.whatsapp.net', id: 'M1', fromMe: false, ...over },
  messageTimestamp: 1764936000,
  pushName: 'Ana',
  message: body,
  ...extra,
})

describe('WhatsApp channel', () => {
  it('shows typing and takes it away with WhatsApp’s paused state', async () => {
    const { transport, link, stop, done } = await listening()
    await transport.typing('628@s.whatsapp.net')
    await transport.stopTyping('628@s.whatsapp.net')
    expect(link.presence).toEqual(['composing 628@s.whatsapp.net', 'paused 628@s.whatsapp.net'])
    stop.abort()
    await done
  })

  it('shows each link code until the number scans one, then reconnects as WhatsApp asks and names the number', async () => {
    const first = new FakeLink()
    const second = new FakeLink()
    const { transport, codes, opened, script } = setup([first, second])
    script.set(first, (link) => {
      link.update({ qr: 'code-1' })
      link.update({ qr: 'code-2' })
      link.update({ state: 'close', code: 515 })
    })
    script.set(second, (link) => link.update({ state: 'open' }))
    expect(await transport.connect()).toEqual({
      id: '6281100000000',
      name: '+6281100000000',
      link: 'https://wa.me/6281100000000',
    })
    expect(codes).toEqual(['code-1', 'code-2', null])
    expect(opened).toHaveLength(2)
    expect(first.closed).toBe(true)
  })

  it('says the code expired when nobody scanned it', async () => {
    const link = new FakeLink()
    const { transport, script } = setup([link])
    script.set(link, (l) => {
      l.update({ qr: 'code-1' })
      l.update({ state: 'close', code: 408 })
    })
    await expect(transport.connect()).rejects.toThrow(/expired/)
  })

  it('lists only the groups the number can post in', async () => {
    const { transport, link, stop, done } = await listening()
    const group = (id: string, over: Partial<WhatsAppGroup> = {}): WhatsAppGroup => ({
      id: `${id}@g.us`,
      subject: id,
      participants: [{ id: '99887766@lid', admin: null }],
      ...over,
    })
    link.joined = [
      group('family'),
      group('community', { isCommunity: true }),
      group('announcements', { announce: true }),
      group('mine', { announce: true, participants: [{ id: '99887766@lid', admin: 'admin' }] }),
    ]
    expect(await transport.chats()).toEqual([
      { id: 'family@g.us', name: 'family', kind: 'group' },
      { id: 'mine@g.us', name: 'mine', kind: 'group' },
    ])
    stop.abort()
    await done
  })

  it('deletes the device keys when WhatsApp signs the host out', async () => {
    const { link, done, authDir } = await listening()
    link.update({ state: 'close', code: 401 })
    await expect(done).rejects.toThrow(/signed this host out/)
    expect(existsSync(authDir)).toBe(false)
  })

  it('reads direct and group messages, mentions by LID, replies to Ramu and skips its own and status posts', async () => {
    const { link, events, stop, done } = await listening()
    link.receive(
      text({ remoteJid: '1234@lid', remoteJidAlt: '6281200000000@s.whatsapp.net' }, { conversation: ' hello ' }),
      text({ fromMe: true, id: 'M2' }, { conversation: 'mine' }),
      text({ remoteJid: 'status@broadcast', id: 'M3' }, { conversation: 'story' }),
      text(
        { remoteJid: '1203@g.us', id: 'M4', participant: '555@lid', participantAlt: '6281300000000@s.whatsapp.net' },
        {
          extendedTextMessage: {
            text: '@99887766 fix what Budi said',
            contextInfo: {
              stanzaId: 'R1',
              participant: '6281100000000@s.whatsapp.net',
              mentionedJid: ['99887766@lid'],
              quotedMessage: { conversation: 'Done.' },
            },
          },
        },
        { pushName: 'Budi' },
      ),
    )
    await tick()
    expect(events).toEqual([
      {
        kind: 'message',
        message: {
          id: 'M1',
          conversation: { id: '1234@lid', kind: 'direct', name: 'Ana' },
          sender: { id: '6281200000000', name: 'Ana' },
          text: 'hello',
          at: 1764936000000,
          mentionsBot: false,
        },
      },
      {
        kind: 'message',
        message: {
          id: 'M4',
          conversation: { id: '1203@g.us', kind: 'group', name: 'Team' },
          sender: { id: '6281300000000', name: 'Budi' },
          text: '@99887766 fix what Budi said',
          at: 1764936000000,
          mentionsBot: true,
          replyTo: { id: 'R1', fromBot: true, sender: '+6281100000000', text: 'Done.' },
        },
      },
    ])
    stop.abort()
    await done
  })

  it('offers choices as numbered lines and reads the number back as the choice', async () => {
    const { link, transport, events, stop, done } = await listening()
    const owner = '6281200000000@s.whatsapp.net'
    // Without an offer, a number is an ordinary message.
    link.receive(text({ id: 'A1' }, { conversation: '1' }))
    await tick()
    await transport.send(owner, 'Budi asked for a change on WhatsApp: push the fix', {
      choices: [
        { label: 'Run it', data: 'run:abc' },
        { label: 'Ignore', data: 'skip:abc' },
      ],
    })
    expect(link.sent.at(-1)?.text).toBe(
      'Budi asked for a change on WhatsApp: push the fix\n\n1. Run it\n2. Ignore\n\nReply with the number.',
    )
    link.receive(text({ id: 'A2' }, { conversation: ' 1 ' }))
    // The offer is answered once; the same number again is a message.
    link.receive(text({ id: 'A3' }, { conversation: '1' }))
    await tick()
    expect(
      events.map((event) =>
        event.kind === 'choice' ? event.choice.data : event.kind === 'message' ? event.message.text : '',
      ),
    ).toEqual(['1', 'run:abc', '1'])
    stop.abort()
    await done
  })

  it('replies quoting the message and swaps its status reaction on it', async () => {
    const { link, transport, stop, done } = await listening()
    const group = '1203@g.us'
    link.receive(
      text({ remoteJid: group, id: 'G1', participant: '6281300000000@s.whatsapp.net' }, { conversation: 'Ramu?' }),
    )
    await tick()
    await transport.send(group, 'On it.', { replyTo: 'G1' })
    expect(link.sent).toEqual([{ jid: group, text: 'On it.', quoted: 'G1' }])
    await transport.mark(group, 'G1', 'working')
    await transport.mark(group, 'G1', null)
    expect(link.reactions.map((reaction) => [reaction.key.participant, reaction.emoji])).toEqual([
      ['6281300000000@s.whatsapp.net', '👀'],
      ['6281300000000@s.whatsapp.net', ''],
    ])
    stop.abort()
    await done
  })

  it('reads reactions, edits and deletions, and skips a reaction taken away', async () => {
    const { link, events, stop, done } = await listening()
    const group = '1203@g.us'
    const budi = { remoteJid: group, participant: '6281300000000@s.whatsapp.net' }
    link.receive(
      text({ ...budi, id: 'X1' }, { reactionMessage: { key: { id: 'S1' }, text: '👍' } }, { pushName: 'Budi' }),
      text({ ...budi, id: 'X2' }, { reactionMessage: { key: { id: 'S1' }, text: '' } }, { pushName: 'Budi' }),
      // Newer apps wrap an edit; older ones send the protocol message bare.
      text(
        { ...budi, id: 'X3' },
        {
          editedMessage: {
            message: {
              protocolMessage: { key: { id: 'G1' }, type: 14, editedMessage: { conversation: 'Ramu, fix the login' } },
            },
          },
        },
        { pushName: 'Budi' },
      ),
      text({ id: 'X4' }, { protocolMessage: { key: { id: 'M1' }, type: 14, editedMessage: { conversation: 'hi' } } }),
      text({ ...budi, id: 'X5' }, { protocolMessage: { key: { id: 'G2' }, type: 0 } }),
    )
    await tick()
    expect(events).toEqual([
      {
        kind: 'reaction',
        reaction: {
          conversationId: group,
          messageId: 'S1',
          sender: { id: '6281300000000', name: 'Budi' },
          emoji: '👍',
        },
      },
      {
        kind: 'edited',
        message: {
          id: 'G1',
          conversation: { id: group, kind: 'group', name: 'Team' },
          sender: { id: '6281300000000', name: 'Budi' },
          text: 'Ramu, fix the login',
          at: 1764936000000,
          mentionsBot: false,
        },
      },
      {
        kind: 'edited',
        message: {
          id: 'M1',
          conversation: { id: '6281200000000@s.whatsapp.net', kind: 'direct', name: 'Ana' },
          sender: { id: '6281200000000', name: 'Ana' },
          text: 'hi',
          at: 1764936000000,
          mentionsBot: false,
        },
      },
      { kind: 'deleted', conversationId: group, messageId: 'G2' },
    ])
    stop.abort()
    await done
  })

  it("names the sent message and edits Ramu's own message only while WhatsApp allows it", async () => {
    const { link, transport, stop, done } = await listening()
    const owner = '6281200000000@s.whatsapp.net'
    expect(await transport.send(owner, 'The build failed.')).toBe('S1')
    await transport.edit(owner, 'S1', 'The build failed.\n\n✓ Dealt with')
    // Sent before the host started: tried, and WhatsApp decides.
    await transport.edit(owner, 'OLD', 'Old notice\n\n✓ Dealt with')
    expect(link.edits).toEqual([
      { jid: owner, id: 'S1', text: 'The build failed.\n\n✓ Dealt with' },
      { jid: owner, id: 'OLD', text: 'Old notice\n\n✓ Dealt with' },
    ])
    vi.useFakeTimers({ now: Date.now() + 16 * 60_000, toFake: ['Date'] })
    try {
      await transport.edit(owner, 'S1', 'too late')
    } finally {
      vi.useRealTimers()
    }
    expect(link.edits).toHaveLength(2)
    stop.abort()
    await done
  })

  it('signs the device out and deletes its keys on unlink', async () => {
    const { link, transport, authDir, stop, done } = await listening()
    await transport.unlink()
    expect(link.loggedOut).toBe(true)
    expect(existsSync(authDir)).toBe(false)
    stop.abort()
    await done
  })

  it('sends one message whether or not it should notify, having no silent send', async () => {
    const { link, transport, stop, done } = await listening()
    await transport.send('1203@g.us', 'Done.', { notify: 'never' })
    expect(link.sent).toEqual([{ jid: '1203@g.us', text: 'Done.' }])
    stop.abort()
    await done
  })

  it('uploads a picture with its caption', async () => {
    const { transport, link, stop, done } = await listening()
    const file = { name: 'shot.png', mime: 'image/png', data: Buffer.from('png'), caption: 'After' }
    await transport.sendFiles('1234@lid', [file])
    expect(link.files).toEqual([{ jid: '1234@lid', file }])
    await transport.sendFiles('1234@lid', [file, { ...file, name: 'two.png' }])
    expect(link.albums).toEqual([2])
    expect(link.files.slice(1).map((sent) => [sent.file.name, sent.album])).toEqual([
      ['shot.png', 'A1'],
      ['two.png', 'A1'],
    ])
    stop.abort()
    await done
  })

  it('takes messages written while the number was offline, but not old ones or its own', () => {
    const now = 1_800_000_000_000
    const at = (id: string, hoursAgo: number, fromMe = false) => ({
      key: { id, fromMe },
      messageTimestamp: now / 1000 - hoursAgo * 3600,
    })
    const waited = [at('new', 3), at('old', 30), at('mine', 1, true)]
    expect(newMessages(waited, 'append', now).map((message) => message.key.id)).toEqual(['new'])
    expect(newMessages(waited, 'notify', now)).toHaveLength(3)
    expect(newMessages(waited, 'prepend', now)).toEqual([])
  })

  it('writes bold, edits and captions with WhatsApp’s own marks', async () => {
    const { transport, link, stop, done } = await listening()
    const jid = '6281200000000@s.whatsapp.net'
    await transport.send(
      jid,
      'Yang terakhir ke-log itu **10 Des**:\n\n- DEV-626: 1 jam\n\nDraft **14 Des (1,5 jam)**, tapi **belum di-post**.',
    )
    expect(link.sent.at(-1)?.text).toBe(
      'Yang terakhir ke-log itu *10 Des*:\n\n- DEV-626: 1 jam\n\nDraft *14 Des (1,5 jam)*, tapi *belum di-post*.',
    )
    await transport.edit(jid, 'S1', '**Done** ~~now~~')
    expect(link.edits.at(-1)?.text).toBe('*Done* ~now~')
    await transport.sendFiles(jid, [
      { name: 'a.png', mime: 'image/png', data: Buffer.from('png'), caption: '**After**' },
    ])
    expect(link.files.at(-1)?.file.caption).toBe('*After*')
    stop.abort()
    await done
  })
})
