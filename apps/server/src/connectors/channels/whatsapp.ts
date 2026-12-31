import { mkdir, rm } from 'node:fs/promises'
import type { WAMessage } from '@whiskeysockets/baileys'
import { translate } from '@ramu/shared/i18n'
import { chatMessage, chatMessages } from './format'
import { isPhoto } from './outgoingFiles'
import { isQuotedNote, MediaError, mediaName, mergeAlbum, quotedFiles, quotedNote, type IncomingMedia } from './media'
import { SendUnsure, SignedOut } from './transport'
import type {
  ChannelFile,
  ChannelMark,
  ChannelTransport,
  IncomingEvent,
  IncomingMessage,
  ListedChat,
  OutgoingOptions,
} from './transport'

/** WhatsApp shows long messages in full, but a reply is easier to read in parts. */
const MESSAGE_LIMIT = 4000
/** WhatsApp plays a video up to this size in the chat; a larger one goes as a file. */
const VIDEO_BYTES = 64_000_000
const MARKS: Record<ChannelMark, string> = {
  working: '👀',
  done: '✅',
  failed: '❌',
  like: '👍',
  love: '❤️',
  laugh: '😂',
  thanks: '🙏',
  celebrate: '🎉',
}
/** Baileys' close codes Ramu treats differently from a dropped connection. */
const LOGGED_OUT = 401
const RESTART_REQUIRED = 515
const REPLACED = 440
/** How long a message written while the number was offline is still answered. */
const OFFLINE_KEPT = 24 * 60 * 60_000
/** WhatsApp lets a sender edit their message for 15 minutes after sending it. */
const EDIT_WINDOW_MS = 15 * 60_000
/** Baileys' protocol message types for a message deleted for everyone and one edited. */
const REVOKE = 0
const MESSAGE_EDIT = 14
const LOGGED_OUT_MESSAGE = 'WhatsApp signed this host out. Scan the new code with the separate number to link it again.'

type Size = number | { toNumber(): number } | null
const sizeOf = (size: Size | undefined): number | undefined => {
  const bytes = typeof size === 'number' ? size : size?.toNumber()
  return bytes && bytes > 0 ? bytes : undefined
}
type Text = { text?: string | null; contextInfo?: Context | null } | null
interface Context {
  stanzaId?: string | null
  participant?: string | null
  mentionedJid?: string[] | null
  quotedMessage?: Content | null
  isForwarded?: boolean | null
}
/** A picture, video, document, voice note or sticker as WhatsApp describes it. */
interface MediaInfo {
  caption?: string | null
  mimetype?: string | null
  fileName?: string | null
  fileLength?: Size
  seconds?: number | null
  /** An audio message recorded in the app, a voice note. */
  ptt?: boolean | null
  contextInfo?: Context | null
}
interface Place {
  degreesLatitude?: number | null
  degreesLongitude?: number | null
  name?: string | null
  address?: string | null
  contextInfo?: Context | null
}
interface Content {
  conversation?: string | null
  extendedTextMessage?: Text
  imageMessage?: MediaInfo | null
  videoMessage?: MediaInfo | null
  documentMessage?: MediaInfo | null
  audioMessage?: MediaInfo | null
  stickerMessage?: MediaInfo | null
  locationMessage?: Place | null
  liveLocationMessage?: Place | null
  contactMessage?: { displayName?: string | null; contextInfo?: Context | null } | null
  contactsArrayMessage?: { contacts?: { displayName?: string | null }[] | null; contextInfo?: Context | null } | null
  pollCreationMessage?: { name?: string | null; options?: { optionName?: string | null }[] | null } | null
  /** Messages in disappearing chats, view-once media and documents with a caption arrive inside one of these. */
  ephemeralMessage?: { message?: Content | null } | null
  viewOnceMessage?: { message?: Content | null } | null
  viewOnceMessageV2?: { message?: Content | null } | null
  viewOnceMessageV2Extension?: { message?: Content | null } | null
  documentWithCaptionMessage?: { message?: Content | null } | null
  /** A reaction someone gave, with the reacted message's key; an empty text takes the reaction away. */
  reactionMessage?: { key?: { id?: string | null } | null; text?: string | null } | null
  /** A deletion for everyone or an edit, of the message with this key. */
  protocolMessage?: { key?: { id?: string | null } | null; type?: number | null; editedMessage?: Content | null } | null
  /** Newer apps wrap an edit's protocol message in this. */
  editedMessage?: { message?: Content | null } | null
}
/** The parts of one WhatsApp message Ramu reads, as Baileys gives them. */
export interface WhatsAppMessage {
  key: {
    remoteJid?: string | null
    remoteJidAlt?: string | null
    fromMe?: boolean | null
    id?: string | null
    participant?: string | null
    participantAlt?: string | null
  }
  messageTimestamp?: number | { toNumber(): number } | null
  pushName?: string | null
  message?: Content | null
}

/** A connection change: a new link code to show, the connection opening, or it closing with Baileys' code. */
export type WhatsAppConnection = { qr: string } | { state: 'open' } | { state: 'close'; code: number }

/** A group as Baileys lists it. */
export interface WhatsAppGroup {
  id: string
  subject: string
  /** Only admins post in it. */
  announce?: boolean
  /** A community itself, which takes no messages; its groups do. */
  isCommunity?: boolean
  participants: { id: string; lid?: string; phoneNumber?: string; admin?: string | null }[]
}

/** The part of Baileys Ramu uses, so the transport can be tried with a fake one that never reaches WhatsApp. */
export interface WhatsAppLink {
  /** The linked number's own ids, once linked: its phone-number JID and its LID. */
  me(): { id: string; lid?: string } | undefined
  onConnection(listener: (update: WhatsAppConnection) => void): void
  /** New messages, not history being synced. */
  onMessages(listener: (messages: WhatsAppMessage[]) => void): void
  /** Resolves to the sent message's id. */
  sendText(jid: string, text: string, quoted?: WhatsAppMessage): Promise<string | undefined>
  /** Sends a file, as part of an album when it has one, quoting a message when given. */
  sendFile(
    jid: string,
    file: ChannelFile,
    options?: { quoted?: WhatsAppMessage; album?: WhatsAppMessage['key'] },
  ): Promise<void>
  /** Starts an album of this many pictures, which each then names. */
  openAlbum(jid: string, pictures: number, quoted?: WhatsAppMessage): Promise<WhatsAppMessage['key'] | undefined>
  /** Downloads and decrypts the file a message carries. */
  download(message: WhatsAppMessage): Promise<Buffer>
  /** Rewrites a message this number sent. */
  editText(jid: string, id: string, text: string): Promise<void>
  react(jid: string, key: WhatsAppMessage['key'], emoji: string): Promise<void>
  /** Shows "typing…" in the chat. */
  typing?(jid: string): Promise<void>
  /** Takes "typing…" away again. */
  stopTyping?(jid: string): Promise<void>
  groupName(jid: string): Promise<string>
  /** Every group the number is in. */
  groups(): Promise<WhatsAppGroup[]>
  logout(): Promise<void>
  close(): void
}
export type WhatsAppOpener = (authDir: string) => Promise<WhatsAppLink>

const quiet = {
  level: 'silent',
  child: () => quiet,
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
}

/**
 * The messages to act on. Baileys gives those written while the number was offline as `append`, along with what was sent
 * from the linked phone; ones older than a day are no longer worth an answer.
 */
export function newMessages<T extends Pick<WhatsAppMessage, 'key' | 'messageTimestamp'>>(
  messages: T[],
  type: string,
  now = Date.now(),
): T[] {
  if (type !== 'append') return type === 'notify' ? messages : []
  return messages.filter(({ key, messageTimestamp: at }) => {
    const seconds = typeof at === 'number' ? at : (at?.toNumber() ?? 0)
    return !key.fromMe && now - seconds * 1000 < OFFLINE_KEPT
  })
}

/**
 * Opens Baileys with the device keys kept in `authDir`. The library is loaded only here, when a WhatsApp channel is
 * used, so hosts without one never load it.
 */
export const openWhatsApp: WhatsAppOpener = async (authDir) => {
  const baileys = await import('@whiskeysockets/baileys')
  // The folder holds the linked device's keys, which act as the number, so only this account may read it.
  await mkdir(authDir, { recursive: true, mode: 0o700 })
  const { state, saveCreds } = await baileys.useMultiFileAuthState(authDir)
  const socket = baileys.makeWASocket({
    auth: state,
    logger: quiet,
    browser: baileys.Browsers.macOS('Ramu'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    generateHighQualityLinkPreview: false,
  })
  socket.ev.on('creds.update', () => void saveCreds().catch(() => {}))
  return {
    me: () => (socket.user ? { id: socket.user.id, ...(socket.user.lid ? { lid: socket.user.lid } : {}) } : undefined),
    onConnection: (listener) =>
      socket.ev.on('connection.update', (update) => {
        if (update.qr) listener({ qr: update.qr })
        if (update.connection === 'open') listener({ state: 'open' })
        if (update.connection === 'close') {
          const error = update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined
          listener({ state: 'close', code: error?.output?.statusCode ?? 0 })
        }
      }),
    onMessages: (listener) =>
      socket.ev.on('messages.upsert', ({ messages, type }) => {
        const fresh = newMessages(messages, type)
        if (fresh.length) listener(fresh)
      }),
    sendText: async (jid, text, quoted) => {
      // Baileys reads only the quoted message's key and content, which this message is as Baileys gave it.
      const sent = await socket
        .sendMessage(jid, { text }, quoted ? { quoted: quoted as WAMessage } : {})
        .catch((error: { output?: { statusCode?: number } }) => {
          // WhatsApp did not confirm it in time, which says nothing of whether it went out.
          if (error.output?.statusCode === 408) throw new SendUnsure('WhatsApp did not confirm the message in time.')
          throw error
        })
      return sent?.key.id ?? undefined
    },
    sendFile: async (jid, file, { quoted, album } = {}) => {
      const caption = file.caption ? { caption: file.caption } : {}
      const mimetype = file.mime
      const media = isPhoto(file)
        ? { image: file.data, mimetype, ...caption }
        : mimetype === 'video/mp4' && file.data.length <= VIDEO_BYTES
          ? { video: file.data, mimetype, ...caption }
          : // As a file, audio keeps its name and caption and a GIF keeps moving.
            { document: file.data, mimetype, fileName: file.name, ...caption }
      await socket.sendMessage(
        jid,
        {
          ...media,
          ...(album ? { association: { type: 'MEDIA_ALBUM' as const, parent: album as WAMessage['key'] } } : {}),
        },
        quoted ? { quoted: quoted as WAMessage } : {},
      )
    },
    openAlbum: async (jid, pictures, quoted) =>
      (
        await socket.sendMessage(
          jid,
          { album: { expectedImageCount: pictures } },
          quoted ? { quoted: quoted as WAMessage } : {},
        )
      )?.key,
    download: async (message) =>
      await baileys.downloadMediaMessage(
        message as WAMessage,
        'buffer',
        {},
        { logger: quiet as never, reuploadRequest: socket.updateMediaMessage },
      ),
    editText: async (jid, id, text) => {
      await socket.sendMessage(jid, { text, edit: { remoteJid: jid, fromMe: true, id } })
    },
    react: async (jid, key, emoji) => {
      await socket.sendMessage(jid, { react: { text: emoji, key } })
    },
    typing: (jid) => socket.sendPresenceUpdate('composing', jid),
    stopTyping: (jid) => socket.sendPresenceUpdate('paused', jid),
    groupName: async (jid) => (await socket.groupMetadata(jid)).subject,
    groups: async () => Object.values(await socket.groupFetchAllParticipating()),
    logout: () => socket.logout(),
    close: () => void socket.end(undefined),
  }
}

/** A JID's user part, without the device: `62812…:3@s.whatsapp.net` is `62812…`. */
const userOf = (jid: string) => jid.split('@')[0]!.split(':')[0]!
const isPhone = (jid: string | null | undefined): jid is string => Boolean(jid?.endsWith('@s.whatsapp.net'))

/** The content inside the wrappers WhatsApp puts around disappearing, view-once and captioned messages. */
function unwrap(content: Content | null | undefined): Content | null {
  let current = content ?? null
  for (let depth = 0; depth < 5 && current; depth++) {
    const inner =
      current.ephemeralMessage?.message ??
      current.viewOnceMessage?.message ??
      current.viewOnceMessageV2?.message ??
      current.viewOnceMessageV2Extension?.message ??
      current.documentWithCaptionMessage?.message
    if (!inner) break
    current = inner
  }
  return current
}

function textOf(raw: Content | null | undefined): { text: string; context: Context | null } {
  const content = unwrap(raw)
  if (!content) return { text: '', context: null }
  const media =
    content.imageMessage ??
    content.videoMessage ??
    content.documentMessage ??
    content.audioMessage ??
    content.stickerMessage ??
    content.locationMessage ??
    content.liveLocationMessage ??
    content.contactMessage ??
    content.contactsArrayMessage
  const caption = media && 'caption' in media ? media.caption : undefined
  return {
    text: content.conversation ?? content.extendedTextMessage?.text ?? caption ?? '',
    context: content.extendedTextMessage?.contextInfo ?? media?.contextInfo ?? null,
  }
}

/** Parts of a message that carry no request of their own: albums name their pictures, which arrive on their own. */
const SILENT_PARTS = new Set([
  'messageContextInfo',
  'senderKeyDistributionMessage',
  'albumMessage',
  'reactionMessage',
  'protocolMessage',
  'editedMessage',
  'conversation',
  'extendedTextMessage',
])

const MEDIA_KINDS = [
  ['imageMessage', 'image', 'image'],
  ['videoMessage', 'video', 'video'],
  ['documentMessage', 'file', 'document'],
  ['audioMessage', 'audio', 'audio'],
  ['stickerMessage', 'sticker', 'sticker'],
] as const

function closeMessage(code: number): string {
  if (code === REPLACED) return 'Another program connected as this linked device. Close it, or unlink and link again.'
  if (code === 408) return 'The link code expired before it was scanned. A new one appears in a moment.'
  if (code === 403) return 'WhatsApp refused this number. It may be banned; link a different separate number.'
  return `WhatsApp closed the connection (${code || 'no reason given'}).`
}

/**
 * A separate WhatsApp number linked to this host as a device, through Baileys, the way WhatsApp Web links. WhatsApp
 * has no buttons for such a device, so choices go out as numbered lines and the owner answers with the number.
 */
export class WhatsAppTransport implements ChannelTransport {
  private link: WhatsAppLink | null = null
  private ids = new Set<string>()
  /** Close code that arrived before listen() was waiting for it. */
  private closedEarly: number | null = null
  private closed: ((code: number) => void) | null = null
  /** Recent messages, to quote them in a reply and react to them. */
  private readonly recent = new Map<string, WhatsAppMessage>()
  /** The choices last offered in each conversation, answered with their number. */
  private readonly choices = new Map<string, string[]>()
  private readonly groupNames = new Map<string, string>()
  /** When each recent message of Ramu's went out, so it is edited only while WhatsApp still allows it. */
  private readonly sentAt = new Map<string, number>()
  /** Messages go out one at a time, paced like a person typing, never in a burst. */
  private sending = Promise.resolve()

  constructor(
    private readonly authDir: string,
    /** Called with each new link code while the number is not linked yet, and null once it is. */
    private readonly pairing: (qr: string | null) => void,
    private readonly language: () => 'en' | 'id' = () => 'en',
    private readonly open: WhatsAppOpener = openWhatsApp,
    private readonly paceMs = 1000,
    /** How long the pictures of one album are waited for before they go on as one message. */
    private readonly albumMs = 1500,
  ) {}

  /** Pictures and videos being gathered into an album, by chat and sender. */
  private readonly albums = new Map<string, { message: IncomingMessage; timer: ReturnType<typeof setTimeout> }>()

  async connect(signal?: AbortSignal) {
    for (;;) {
      signal?.throwIfAborted()
      const link = await this.open(this.authDir)
      const outcome = await new Promise<'open' | number>((resolve) => {
        let opened = false
        const abort = () => resolve(-1)
        signal?.addEventListener('abort', abort, { once: true })
        link.onConnection((update) => {
          if ('qr' in update) {
            if (!opened) this.pairing(update.qr)
          } else if (update.state === 'open' && !opened) {
            opened = true
            signal?.removeEventListener('abort', abort)
            resolve('open')
          } else if (update.state === 'close') {
            signal?.removeEventListener('abort', abort)
            if (!opened) resolve(update.code)
            else if (this.closed) this.closed(update.code)
            else this.closedEarly = update.code
          }
        })
      })
      if (outcome === 'open') {
        const me = link.me()
        if (!me) {
          link.close()
          throw new Error('WhatsApp linked without naming the number. Unlink and link again.')
        }
        this.link = link
        this.ids = new Set([userOf(me.id), ...(me.lid ? [userOf(me.lid)] : [])])
        this.pairing(null)
        const number = userOf(me.id)
        return { id: number, name: `+${number}`, link: `https://wa.me/${number}` }
      }
      link.close()
      signal?.throwIfAborted()
      // WhatsApp asks for a fresh connection right after the code is scanned; that is the link completing.
      if (outcome === RESTART_REQUIRED) continue
      if (outcome === LOGGED_OUT) {
        await this.forget()
        throw new SignedOut(LOGGED_OUT_MESSAGE)
      }
      throw new Error(closeMessage(outcome))
    }
  }

  async listen(on: (event: IncomingEvent) => void, signal: AbortSignal): Promise<void> {
    if (!this.link) await this.connect(signal)
    const link = this.link!
    // Messages are read one after another, so one that needs its group's name looked up keeps its place.
    let reading = Promise.resolve()
    link.onMessages((messages) => {
      for (const message of messages) reading = reading.then(() => this.dispatch(message, on)).catch(() => {})
    })
    await new Promise<void>((resolve, reject) => {
      const stop = () => {
        this.closed = null
        this.link = null
        link.close()
        resolve()
      }
      signal.addEventListener('abort', stop, { once: true })
      this.closed = (code) => {
        signal.removeEventListener('abort', stop)
        this.closed = null
        this.link = null
        link.close()
        if (code === LOGGED_OUT) void this.forget().finally(() => reject(new SignedOut(LOGGED_OUT_MESSAGE)))
        else reject(new Error(closeMessage(code)))
      }
      if (this.closedEarly !== null) this.closed(this.closedEarly)
    })
  }

  private async dispatch(message: WhatsAppMessage, on: (event: IncomingEvent) => void) {
    const { key } = message
    const jid = key.remoteJid
    if (!jid || !key.id || key.fromMe) return
    // Status updates, broadcast lists and channels are not conversations Ramu takes part in.
    if (jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return
    const group = jid.endsWith('@g.us')
    // A sender is known by phone number where WhatsApp gives one, so Can ask entries can be typed as numbers.
    const from = group ? [key.participantAlt, key.participant] : [key.remoteJidAlt, jid]
    const senderJid = from.find(isPhone) ?? from.find(Boolean)
    if (!senderJid) return
    const senderId = userOf(senderJid)
    const sender = { id: senderId, name: message.pushName?.trim() || (isPhone(senderJid) ? `+${senderId}` : senderId) }
    const content = message.message
    const reaction = content?.reactionMessage
    if (reaction) {
      const emoji = reaction.text?.trim()
      // A reaction taken away answers nothing.
      if (emoji && reaction.key?.id)
        on({ kind: 'reaction', reaction: { conversationId: jid, messageId: reaction.key.id, sender, emoji } })
      return
    }
    const protocol = content?.protocolMessage ?? content?.editedMessage?.message?.protocolMessage
    if (protocol) {
      const target = protocol.key?.id
      if (!target) return
      if (protocol.type === REVOKE) {
        this.recent.delete(`${jid}:${target}`)
        on({ kind: 'deleted', conversationId: jid, messageId: target })
      } else if (protocol.type === MESSAGE_EDIT && protocol.editedMessage) {
        const edited: WhatsAppMessage = { ...message, key: { ...key, id: target }, message: protocol.editedMessage }
        const incoming = await this.incoming(edited, group, sender)
        if (!incoming?.text) return
        if (this.recent.has(`${jid}:${target}`)) remember(this.recent, `${jid}:${target}`, edited)
        on({ kind: 'edited', message: incoming })
      }
      return
    }
    const incoming = await this.incoming(message, group, sender)
    if (!incoming) return
    remember(this.recent, `${jid}:${key.id}`, message)
    const offered = this.choices.get(jid)
    const picked =
      offered && /^\d{1,2}$/.test(incoming.text) && !incoming.media?.length
        ? offered[Number(incoming.text) - 1]
        : undefined
    if (!group && picked) {
      this.choices.delete(jid)
      on({ kind: 'choice', choice: { conversationId: jid, sender, data: picked } })
      return
    }
    // Pictures and videos sent together arrive as separate messages; they are one request.
    if (
      this.albumMs > 0 &&
      incoming.media?.some((file) => !file.quoted && (file.kind === 'image' || file.kind === 'video'))
    )
      return this.gather(`${jid}:${sender.id}`, incoming, on)
    on({ kind: 'message', message: incoming })
  }

  private gather(key: string, message: IncomingMessage, on: (event: IncomingEvent) => void) {
    const held = this.albums.get(key)
    if (held) clearTimeout(held.timer)
    const merged = held ? mergeAlbum(held.message, message) : message
    const timer = setTimeout(() => {
      this.albums.delete(key)
      on({ kind: 'message', message: merged })
    }, this.albumMs)
    this.albums.set(key, { message: merged, timer })
  }

  /** The files and one-line descriptions in a message, and in the one it quotes. */
  private described(
    message: WhatsAppMessage,
    content: Content | null,
    context: Context | null,
  ): { media: IncomingMedia[]; notes: string[] } {
    const media: IncomingMedia[] = []
    const notes: string[] = []
    const collect = (found: Content | null, quoted: boolean, source: WhatsAppMessage) => {
      if (!found) return
      const note = (text: string) => notes.push(quoted ? quotedNote(text) : text)
      for (const [field, kind, fallback] of MEDIA_KINDS) {
        const info = found[field]
        if (!info) continue
        const mime = info.mimetype?.split(';')[0] ?? undefined
        const size = sizeOf(info.fileLength)
        media.push({
          kind: kind === 'audio' && info.ptt ? 'voice' : kind,
          name: mediaName(info.fileName, kind === 'audio' && info.ptt ? 'voice-note' : fallback, mime),
          ...(mime ? { mime } : {}),
          ...(size ? { size } : {}),
          ...(info.seconds ? { seconds: info.seconds } : {}),
          ...(quoted ? { quoted: true } : {}),
          download: (limit) => this.fetch(source, limit, size),
        })
      }
      const place = found.locationMessage ?? found.liveLocationMessage
      if (place)
        note(
          `Shared location: ${place.degreesLatitude}, ${place.degreesLongitude}${[place.name, place.address].filter(Boolean).length ? ` (${[place.name, place.address].filter(Boolean).join(', ')})` : ''}`,
        )
      if (found.contactMessage) note(`Shared contact: ${found.contactMessage.displayName ?? 'unnamed'}`)
      if (found.contactsArrayMessage)
        note(
          `Shared contacts: ${(found.contactsArrayMessage.contacts ?? []).map((contact) => contact.displayName).join(', ')}`,
        )
      if (found.pollCreationMessage)
        note(
          `Poll: ${found.pollCreationMessage.name ?? ''} (${(found.pollCreationMessage.options ?? []).map((option) => option.optionName).join(' / ')})`,
        )
    }
    collect(content, false, message)
    if (context?.isForwarded) notes.push('Forwarded message')
    const quoted = unwrap(context?.quotedMessage)
    if (quoted && context?.stanzaId)
      collect(quoted, true, {
        key: {
          ...message.key,
          id: context.stanzaId,
          ...(context.participant ? { participant: context.participant } : {}),
        },
        message: quoted,
      })
    const own = content ?? {}
    const unknown = Object.entries(own).filter(
      ([name, value]) => value && !SILENT_PARTS.has(name) && !MEDIA_KINDS.some(([field]) => field === name),
    )
    const known = [
      'locationMessage',
      'liveLocationMessage',
      'contactMessage',
      'contactsArrayMessage',
      'pollCreationMessage',
    ]
    for (const [name] of unknown)
      if (!known.includes(name) && !textOf(content).text && !media.length)
        notes.push(`A WhatsApp message of a type Ramu can't read yet (${name.replace(/Message$/, '')})`)
    return { media, notes: [...new Set(notes)] }
  }

  private async fetch(source: WhatsAppMessage, limit: number, declared: number | undefined): Promise<Buffer> {
    if (declared && declared > limit) throw new MediaError(`it is larger than ${Math.round(limit / 1048576)} MB`)
    let bytes: Buffer
    try {
      bytes = await this.linked().download(source)
    } catch {
      throw new MediaError('WhatsApp would not hand over the file (it may have expired from WhatsApp’s servers)')
    }
    if (bytes.length > limit) throw new MediaError(`it is larger than ${Math.round(limit / 1048576)} MB`)
    return bytes
  }

  /** A text message as Ramu reads it; null when it has no text. */
  private async incoming(
    message: WhatsAppMessage,
    group: boolean,
    sender: IncomingMessage['sender'],
  ): Promise<IncomingMessage | null> {
    const jid = message.key.remoteJid!
    const { text: raw, context } = textOf(message.message)
    const text = raw.trim()
    const { media, notes } = this.described(message, unwrap(message.message), context)
    if ((!text && !media.length && !notes.length) || !message.key.id) return null
    const quoted = context?.stanzaId ? textOf(context.quotedMessage) : null
    const quotedFrom = context?.participant ? userOf(context.participant) : null
    const timestamp = message.messageTimestamp
    const seconds = typeof timestamp === 'number' ? timestamp : (timestamp?.toNumber() ?? 0)
    return {
      id: message.key.id,
      conversation: {
        id: jid,
        kind: group ? 'group' : 'direct',
        name: group ? await this.groupName(jid) : sender.name,
      },
      sender,
      text,
      at: seconds ? seconds * 1000 : Date.now(),
      mentionsBot: (context?.mentionedJid ?? []).some((mentioned) => this.ids.has(userOf(mentioned))),
      ...(quoted && context?.stanzaId
        ? {
            replyTo: {
              id: context.stanzaId,
              fromBot: quotedFrom !== null && this.ids.has(quotedFrom),
              sender: quotedFrom ? `+${quotedFrom}` : 'Someone',
              text: (
                quoted.text ||
                [quotedFiles(media), ...notes.filter(isQuotedNote).map((note) => note.slice(quotedNote('').length))]
                  .filter(Boolean)
                  .join(' ')
              ).trim(),
            },
          }
        : {}),
      ...(media.length ? { media } : {}),
      ...(notes.length ? { notes } : {}),
    }
  }

  private async groupName(jid: string): Promise<string> {
    const known = this.groupNames.get(jid)
    if (known) return known
    const name = await (this.link?.groupName(jid) ?? Promise.resolve(jid)).catch(() => jid)
    remember(this.groupNames, jid, name)
    return name
  }

  private linked(): WhatsAppLink {
    if (!this.link) throw new Error('WhatsApp is not connected right now.')
    return this.link
  }

  async send(conversationId: string, text: string, options: OutgoingOptions = {}): Promise<string | void> {
    let body = text
    const choices = options.choices ?? []
    if (choices.length) {
      this.choices.set(
        conversationId,
        choices.map((choice) => choice.data),
      )
      body = [
        text,
        choices.map((choice, index) => `${index + 1}. ${choice.label}`).join('\n'),
        translate(this.language(), 'Reply with the number.'),
      ].join('\n\n')
    }
    const quoted = options.replyTo ? this.recent.get(`${conversationId}:${options.replyTo}`) : undefined
    let last: string | undefined
    for (const [index, part] of chatMessages(body, 'whatsapp', MESSAGE_LIMIT).entries())
      last = await this.paced(() => this.linked().sendText(conversationId, part.text, index === 0 ? quoted : undefined))
    if (last) remember(this.sentAt, `${conversationId}:${last}`, Date.now())
    return last
  }

  async sendFiles(
    conversationId: string,
    files: ChannelFile[],
    options: Pick<OutgoingOptions, 'replyTo'> = {},
  ): Promise<void> {
    const quoted = options.replyTo ? this.recent.get(`${conversationId}:${options.replyTo}`) : undefined
    const album =
      files.length > 1
        ? await this.paced(() => this.linked().openAlbum(conversationId, files.length, quoted))
        : undefined
    for (const [index, file] of files.entries()) {
      const caption = file.caption && chatMessage(file.caption, 'whatsapp', MESSAGE_LIMIT).text
      await this.paced(() =>
        this.linked().sendFile(
          conversationId,
          { ...file, caption },
          { ...(album ? { album } : index === 0 && quoted ? { quoted } : {}) },
        ),
      )
    }
  }

  /**
   * Rewrites a message Ramu sent, while WhatsApp allows it: within 15 minutes of sending. A message whose sending time
   * is not known here, because it went out before the host restarted, is tried anyway.
   */
  async edit(conversationId: string, messageId: string, text: string): Promise<void> {
    const at = this.sentAt.get(`${conversationId}:${messageId}`)
    if (at !== undefined && Date.now() - at >= EDIT_WINDOW_MS) return
    const body = chatMessage(text, 'whatsapp', MESSAGE_LIMIT).text
    await this.paced(() => this.linked().editText(conversationId, messageId, body))
  }

  private paced<T>(work: () => Promise<T>): Promise<T> {
    const next = this.sending.then(work)
    this.sending = next.then(
      () => pause(this.paceMs),
      () => pause(this.paceMs),
    )
    return next
  }

  async chats(): Promise<ListedChat[]> {
    const mine = (id: string | undefined) => Boolean(id) && this.ids.has(userOf(id!))
    return (await this.linked().groups())
      .filter(
        (group) =>
          !group.isCommunity &&
          (!group.announce ||
            group.participants.some(
              (member) => member.admin && [member.id, member.lid, member.phoneNumber].some(mine),
            )),
      )
      .map((group) => ({ id: group.id, name: group.subject, kind: 'group' as const }))
  }

  async typing(conversationId: string): Promise<void> {
    await this.linked().typing?.(conversationId)
  }

  async stopTyping(conversationId: string): Promise<void> {
    await this.linked().stopTyping?.(conversationId)
  }

  async mark(conversationId: string, messageId: string, mark: ChannelMark | null): Promise<void> {
    const key = this.recent.get(`${conversationId}:${messageId}`)?.key ?? {
      remoteJid: conversationId,
      id: messageId,
      fromMe: false,
    }
    // An empty reaction removes Ramu's earlier one.
    await this.linked().react(conversationId, key, mark ? MARKS[mark] : '')
  }

  /** Signs the device out when connected, so it leaves the phone's Linked devices, and deletes its keys. */
  async unlink(): Promise<void> {
    const link = this.link
    this.link = null
    if (link) {
      await link.logout().catch(() => {})
      link.close()
    }
    await this.forget()
  }

  private forget(): Promise<void> {
    return rm(this.authDir, { recursive: true, force: true })
  }
}

function remember<T>(store: Map<string, T>, key: string, value: T) {
  store.set(key, value)
  // Only the newest messages are quoted or marked; an older one is never answered again.
  if (store.size > 500) store.delete(store.keys().next().value!)
}

function pause(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
}
