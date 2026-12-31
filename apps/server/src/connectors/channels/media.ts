import { basename } from 'node:path'

/** What a person sent besides text, as a chat app describes it; the file itself is fetched only when Ramu answers. */
export interface IncomingMedia {
  kind: 'image' | 'file' | 'audio' | 'voice' | 'video' | 'sticker'
  /** The file's name where the app gives one, otherwise one made from its kind. */
  name: string
  mime?: string
  /** Its size in bytes where the app says before sending it. */
  size?: number
  /** Length of audio and video, in seconds. */
  seconds?: number
  /** It belongs to the message this one replies to, not to this one. */
  quoted?: boolean
  /** Fetches the bytes, refusing anything past `limit`; a failure is a MediaError whose message a person can act on. */
  download(limit: number): Promise<Buffer>
}

/** Why a file could not be read, in words for the agent and the person. `fix` is set when they can change something. */
export class MediaError extends Error {
  constructor(
    message: string,
    readonly fix?: string,
  ) {
    super(message)
  }
}

const EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
  'audio/ogg': '.ogg',
  'audio/opus': '.ogg',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/wav': '.wav',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'text/plain': '.txt',
}

/** A name for the file: the app's own where it has one, else `fallback` with the extension its type implies. */
export function mediaName(name: string | null | undefined, fallback: string, mime?: string | null): string {
  const given = name ? basename(name.replace(/\\/g, '/')).trim() : ''
  if (given) return given
  const type = mime?.split(';')[0]?.trim().toLowerCase() ?? ''
  return `${fallback}${EXTENSIONS[type] ?? ''}`
}

/** Reads a response's body, giving up as soon as it passes `limit` bytes rather than holding a huge file. */
export async function readBody(response: Response, limit: number): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length'))
  if (declared > limit) throw new MediaError(`it is larger than ${megabytes(limit)} MB`)
  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length > limit) throw new MediaError(`it is larger than ${megabytes(limit)} MB`)
    return bytes
  }
  const chunks: Uint8Array[] = []
  let total = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    total += chunk.length
    if (total > limit) {
      await response.body.cancel().catch(() => {})
      throw new MediaError(`it is larger than ${megabytes(limit)} MB`)
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024))

const KIND_LABEL: Record<IncomingMedia['kind'], string> = {
  image: 'image',
  file: 'file',
  audio: 'audio file',
  voice: 'voice note',
  video: 'video',
  sticker: 'sticker',
}

/** A short placeholder for a message that carried no text, such as `[image] [voice note, 7 s]`. */
export function mediaLabel(message: { media?: IncomingMedia[]; notes?: string[] }): string {
  return [
    ...(message.media ?? [])
      .filter((entry) => !entry.quoted)
      .map((entry) => `[${KIND_LABEL[entry.kind]}${entry.seconds ? `, ${entry.seconds} s` : ''}]`),
    ...(message.notes ?? []).filter((note) => !isQuotedNote(note)),
  ].join(' ')
}

/** The files of the message this one answers, as its text stands for them. */
export const quotedFiles = (media: IncomingMedia[] | undefined): string =>
  (media ?? [])
    .filter((entry) => entry.quoted)
    .map((entry) => `[${entry.kind}]`)
    .join(' ')

const QUOTED_NOTE = 'In the message it replies to: '
/** A one-line description that belongs to the message this one answers, not to this one. */
export const quotedNote = (note: string) => `${QUOTED_NOTE}${note}`
export const isQuotedNote = (note: string) => note.startsWith(QUOTED_NOTE)

export const kindLabel = (kind: IncomingMedia['kind']) => KIND_LABEL[kind]

/** Two messages of one album as one: all their files and notes, the first caption, the first message's id. */
export function mergeAlbum<T extends { text: string; mentionsBot: boolean; media?: IncomingMedia[]; notes?: string[] }>(
  held: T,
  next: T,
): T {
  return {
    ...held,
    text: held.text || next.text,
    mentionsBot: held.mentionsBot || next.mentionsBot,
    media: [...(held.media ?? []), ...(next.media ?? [])],
    notes: [...(held.notes ?? []), ...(next.notes ?? [])],
  }
}
