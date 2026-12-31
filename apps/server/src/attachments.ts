import { playableMedia } from '@ramu/shared/playableMedia'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { ContentBlockParam } from '@anthropic-ai/sdk/resources/messages'
import { readMediaChunk } from './mediaChunk'
import type { Attachment, MediaChunk } from '@ramu/shared/types'

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
export const MAX_ATTACHMENTS = 10
const imageTypes: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

/** Audio attachments, by extension, so one can fill a motion's audio file. */
const audioTypes: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
}

/** Video attachments, by extension. */
const videoTypes: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  // What an iPhone records, and its sibling.
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
}

/** 3D model attachments, which may be larger than other attachments. */
const modelTypes: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
}
export const MAX_MODEL_BYTES = 100 * 1024 * 1024
/** A phone video runs far past an image's limit; it arrives in parts (see `beginUpload`). */
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024
const isLarge = (name: string) => !!modelTypes[extname(name).toLowerCase()] || !!videoTypes[extname(name).toLowerCase()]
/** The most bytes a file of this name may have: videos and 3D models more than other files. */
export const attachmentLimit = (name: string) => (isLarge(name) ? MAX_MODEL_BYTES : MAX_ATTACHMENT_BYTES)
const limitFor = attachmentLimit
/** The largest file Ramu sends to a chat app and keeps with the conversation it was sent in. */
export const MAX_SENT_FILE_BYTES = 100 * 1024 * 1024
/** How long a part upload waits for its next part before it is dropped. */
const UPLOAD_IDLE_MS = 30 * 60_000
const MAX_UPLOADS = 8
/**
 * Addresses a player streams one video or audio attachment from, by token, until each expires. Shared by every store on
 * the host: the token a call issues is served by the host's HTTP servers.
 */
const streams = new Map<string, { id: string; download: boolean; until: number }>()
/** How long a player's streaming address works. */
const STREAM_TTL_MS = 30 * 60_000

export const isPdf = (file: Pick<Attachment, 'mimeType'>) => file.mimeType === 'application/pdf'

/** Base64 content blocks for attachments Claude reads natively: images and PDFs (as documents). */
export async function nativeBlocks(attachments: Attachment[]): Promise<ContentBlockParam[]> {
  const blocks = await Promise.all(
    attachments.map(async (file): Promise<ContentBlockParam[]> => {
      if (file.mimeType.startsWith('image/'))
        return [
          {
            type: 'image' as const,
            source: {
              type: 'base64' as const,
              media_type: file.mimeType as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp',
              data: (await readFile(file.path)).toString('base64'),
            },
          },
        ]
      if (isPdf(file))
        return [
          {
            type: 'document' as const,
            title: file.name,
            source: {
              type: 'base64' as const,
              media_type: 'application/pdf' as const,
              data: (await readFile(file.path)).toString('base64'),
            },
          },
        ]
      return []
    }),
  )
  return blocks.flat()
}

/** Files are copied into the app profile so queues and history never depend on originals. */
export class AttachmentStore {
  constructor(private readonly root: string) {
    mkdirSync(root, { recursive: true })
  }

  /**
   * Keeps `bytes` as an attachment, blocking while they are written. For callers that cannot wait; a request handler
   * uses `save`, so a large file never stalls other threads' streaming.
   */
  add(name: string, bytes: Buffer): Attachment {
    const { dir, attachment } = this.entry(name, bytes)
    mkdirSync(dir)
    writeFileSync(attachment.path, bytes)
    writeFileSync(join(dir, 'metadata.json'), JSON.stringify(attachment))
    return attachment
  }

  /** Keeps `bytes` as an attachment. Its metadata is written last, so `get` never finds a half-written one. */
  async save(name: string, bytes: Buffer): Promise<Attachment> {
    const { dir, attachment } = this.entry(name, bytes)
    await mkdir(dir)
    await writeFile(attachment.path, bytes)
    await writeFile(join(dir, 'metadata.json'), JSON.stringify(attachment))
    return attachment
  }

  /** Keeps a file Ramu sent to a chat app, which may be larger than one a person attaches. */
  async saveSent(name: string, bytes: Buffer): Promise<Attachment> {
    const { dir, attachment } = this.entry(name, bytes, MAX_SENT_FILE_BYTES)
    await mkdir(dir)
    await writeFile(attachment.path, bytes)
    await writeFile(join(dir, 'metadata.json'), JSON.stringify({ ...attachment, sent: true }))
    return attachment
  }

  private entry(name: string, bytes: Buffer, limit = limitFor(name)): { dir: string; attachment: Attachment } {
    if (!bytes.length || bytes.length > limit)
      throw new Error(
        modelTypes[extname(name).toLowerCase()]
          ? 'A 3D model must be nonempty and no larger than 100 MB.'
          : videoTypes[extname(name).toLowerCase()]
            ? 'A video must be nonempty and no larger than 100 MB.'
            : 'Each attachment must be nonempty and no larger than 10 MB.',
      )
    const safeName =
      basename(name.replace(/\\/g, '/'))
        // eslint-disable-next-line no-control-regex -- strips control characters on purpose
        .replace(/[\x00-\x1f]/g, '_')
        .slice(0, 180) || 'attachment'
    const id = randomUUID()
    const dir = join(this.root, id)
    const path = join(dir, `content${extname(safeName)}`)
    const mimeType =
      imageTypes[extname(safeName).toLowerCase()] ??
      audioTypes[extname(safeName).toLowerCase()] ??
      videoTypes[extname(safeName).toLowerCase()] ??
      modelTypes[extname(safeName).toLowerCase()] ??
      (extname(safeName).toLowerCase() === '.pdf' ? 'application/pdf' : 'application/octet-stream')
    return { dir, attachment: { id, name: safeName, size: bytes.length, mimeType, path } }
  }

  /** Uploads arriving in parts, by token: a video from a phone is too large for one request. */
  private readonly uploads = new Map<
    string,
    {
      name: string
      size: number
      path: string
      received: number
      parts: number
      at: number
      /** The upload's last part or finish: the next waits for it, so it sees that part's bytes counted. */
      tail: Promise<unknown>
    }
  >()

  private serially<T>(token: string, step: () => Promise<T>): Promise<T> {
    const upload = this.uploads.get(token)
    if (!upload) return Promise.reject(new Error('This upload is no longer waiting. Attach the file again.'))
    const next = upload.tail.then(step, step)
    upload.tail = next.catch(() => undefined)
    return next
  }

  /**
   * Starts an upload of `size` bytes that arrives in parts, in order. The bytes collect in the store's own folder and
   * become an attachment only once all of them have arrived, so a dropped upload leaves nothing behind but its staging.
   */
  async beginUpload(name: string, size: number): Promise<string> {
    if (!Number.isSafeInteger(size) || size <= 0 || size > limitFor(name))
      throw new Error(
        isLarge(name)
          ? 'A video or 3D model must be no larger than 100 MB.'
          : 'Each attachment must be nonempty and no larger than 10 MB.',
      )
    const now = Date.now()
    const stale = [...this.uploads].filter(([, upload]) => now - upload.at > UPLOAD_IDLE_MS)
    for (const [token] of stale) this.uploads.delete(token)
    const dropped = Promise.all(stale.map(([, upload]) => rm(upload.path, { force: true })))
    if (this.uploads.size >= MAX_UPLOADS) {
      await dropped
      throw new Error('Too many uploads at once. Wait for one to finish.')
    }
    const token = randomUUID()
    const dir = join(this.root, '.uploads')
    const path = join(dir, token)
    // Held before the first write, so uploads begun together still count against the limit.
    this.uploads.set(token, { name, size, path, received: 0, parts: 0, at: now, tail: Promise.resolve() })
    try {
      await dropped
      await mkdir(dir, { recursive: true })
      await writeFile(path, '')
    } catch (error) {
      this.uploads.delete(token)
      throw error
    }
    return token
  }

  /** Adds the next part of an upload. Parts arrive in order and never past the size the upload began with. */
  appendUpload(token: string, index: number, bytes: Buffer): Promise<void> {
    return this.serially(token, async () => {
      const upload = this.uploads.get(token)
      if (!upload) throw new Error('This upload is no longer waiting. Attach the file again.')
      if (index !== upload.parts) throw new Error('Upload parts must arrive in order.')
      if (!bytes.length || upload.received + bytes.length > upload.size)
        throw new Error('This part does not fit the upload.')
      await appendFile(upload.path, bytes)
      upload.received += bytes.length
      upload.parts++
      upload.at = Date.now()
    })
  }

  /** Turns a complete upload into an attachment. */
  finishUpload(token: string): Promise<Attachment> {
    return this.serially(token, async () => {
      const upload = this.uploads.get(token)
      if (!upload) throw new Error('This upload is no longer waiting. Attach the file again.')
      if (upload.received !== upload.size) throw new Error('The upload is missing parts. Attach the file again.')
      const bytes = await readFile(upload.path)
      this.uploads.delete(token)
      await rm(upload.path, { force: true })
      return this.save(upload.name, bytes)
    })
  }

  /**
   * A single-file address for a player: a video's bytes are too many to send as a data URL. The token names one
   * attachment, is unguessable and expires after 30 minutes, so the player needs no device sign-in to use it.
   */
  streamToken(id: string): string {
    const file = this.get(id)
    if (!playableMedia(file.mimeType)) throw new Error(`${file.name} is not a video or audio file.`)
    return this.issueToken(id, false)
  }

  /** A token that serves this one file to be saved, whatever its type, and never to be shown. */
  downloadToken(id: string): string {
    return this.issueToken(this.get(id).id, true)
  }

  private issueToken(id: string, download: boolean): string {
    const now = Date.now()
    for (const [token, entry] of streams) if (entry.until <= now) streams.delete(token)
    const token = randomUUID()
    streams.set(token, { id, download, until: now + STREAM_TTL_MS })
    return token
  }

  /** The attachment a stream token names while it is still good, or null. */
  streamed(token: string): (Attachment & { download: boolean }) | null {
    const entry = streams.get(token)
    if (!entry || entry.until <= Date.now()) return null
    try {
      return { ...this.get(entry.id), download: entry.download }
    } catch {
      return null
    }
  }

  get(id: string): Attachment {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid attachment.')
    try {
      const { sent, ...value } = JSON.parse(
        readFileSync(join(this.root, id, 'metadata.json'), 'utf8'),
      ) as Attachment & {
        sent?: boolean
      }
      if (
        value.id !== id ||
        typeof value.name !== 'string' ||
        !value.name ||
        typeof value.mimeType !== 'string' ||
        !Number.isSafeInteger(value.size) ||
        value.size <= 0 ||
        value.size > (sent ? MAX_SENT_FILE_BYTES : limitFor(value.name))
      )
        throw new Error('Invalid attachment metadata.')
      // Derive the location from the store rather than a caller-supplied path.
      const path = join(this.root, id, `content${extname(basename(value.name))}`)
      const info = statSync(path)
      if (!info.isFile() || info.size !== value.size) throw new Error('Attachment bytes changed.')
      return { ...value, path }
    } catch (error) {
      throw new Error('This attachment is unavailable or changed. Attach it again or remove it.', { cause: error })
    }
  }

  /** Deletes an attachment no message uses any more; an unknown or malformed id does nothing. */
  remove(id: string): void {
    if (!/^[a-f0-9-]{36}$/.test(id)) return
    rmSync(join(this.root, id), { recursive: true, force: true })
  }

  /** Validate references without returning file bytes or trusting a device's stored path. */
  status(ids: string[]): { id: string; available: boolean }[] {
    if (ids.length > MAX_ATTACHMENTS) throw new Error('Attach up to 10 files per message.')
    return [...new Set(ids)].map((id) => {
      try {
        this.get(id)
        return { id, available: true }
      } catch {
        return { id, available: false }
      }
    })
  }

  resolve(ids: string[] = []): Attachment[] {
    if (ids.length > MAX_ATTACHMENTS) throw new Error('Attach up to 10 files per message.')
    return [...new Set(ids)].map((id) => this.get(id))
  }

  /** Up to `MEDIA_CHUNK_BYTES` of an attachment from `offset`, for a phone that keeps a copy to play from. */
  async chunk(id: string, offset: number): Promise<MediaChunk> {
    return readMediaChunk(this.get(id).path, offset)
  }

  /** A 3D model attachment's bytes, for the viewer; refused for any other file. */
  async model(id: string): Promise<Buffer> {
    const attachment = this.get(id)
    if (!attachment.mimeType.startsWith('model/')) throw new Error(`${attachment.name} is not a 3D model.`)
    return readFile(attachment.path)
  }

  /** Readable text of a non-image attachment (up to 400 KB), or null for binary files. */
  async text(id: string): Promise<string | null> {
    const attachment = this.get(id)
    if (attachment.mimeType.startsWith('image/')) return null
    const bytes = await readFile(attachment.path)
    const decoded = bytes.subarray(0, 400 * 1024).toString('utf8')
    return decoded.includes('\u0000') || decoded.includes('\ufffd') ? null : decoded
  }

  async preview(id: string): Promise<string | null> {
    const attachment = this.get(id)
    return attachment.mimeType.startsWith('image/')
      ? `data:${attachment.mimeType};base64,${(await readFile(attachment.path)).toString('base64')}`
      : null
  }
}

export async function attachmentPrompt(text: string, attachments: Attachment[] = []): Promise<string> {
  const files = await Promise.all(
    attachments
      .filter((file) => !file.mimeType.startsWith('image/'))
      .map(async (file) => {
        const bytes = await readFile(file.path)
        // Inline readable text; binary files are available by their saved path to provider tools.
        const decoded = bytes.toString('utf8')
        const readable = bytes.length <= 1024 * 1024 && !decoded.includes('\u0000') && !decoded.includes('\ufffd')
        return `Attachment ${JSON.stringify(file.name)} (${file.size} bytes), saved at ${JSON.stringify(file.path)}${readable ? `:\n<attachment-content>\n${decoded}\n</attachment-content>` : '. Use your file-reading tools to inspect it if needed.'}`
      }),
  )
  return [text || 'Please inspect the attached files.', ...files].join('\n\n')
}
