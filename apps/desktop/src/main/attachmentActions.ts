import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { copyFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { fileParts, type ReadPart } from '@ramu/client-runtime/hostFiles'

/** The most a picture from the window may hold, as base64: about 75 MB of image. */
export const MAX_IMAGE_DATA = 100_000_000
const IMAGE_DATA = /^data:image\/(png|jpeg|gif|webp|bmp|avif|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/

/** The bytes and usual extension of a picture given as a `data:` address; throws for anything else. */
export function imageData(url: unknown): { bytes: Buffer; extension: string } {
  const match = typeof url === 'string' && url.length <= MAX_IMAGE_DATA ? IMAGE_DATA.exec(url) : null
  if (!match) throw new Error('Invalid image')
  const type = match[1]!
  return {
    bytes: Buffer.from(match[2]!, 'base64'),
    extension: type === 'jpeg' ? 'jpg' : type === 'svg+xml' ? 'svg' : type,
  }
}

/** A file name to suggest, from one another host or a reply gave: never a path, and never hidden. */
export function suggestedName(name: string, extension?: string): string {
  const plain =
    basename(name.replace(/\\/g, '/'))
      // eslint-disable-next-line no-control-regex -- strips control characters on purpose
      .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
      .replace(/^\.+/, '')
      .trim()
      .slice(0, 120) || 'image'
  return extension && !/\.[a-z0-9]{2,5}$/i.test(plain) ? `${plain}.${extension}` : plain
}

/**
 * Writes beside the chosen file and takes its place only once whole, so a download that fails part-way leaves neither
 * half a file nor a damaged one where an earlier one was.
 */
async function whole(target: string, write: (path: string) => Promise<void>): Promise<void> {
  const partial = join(target, '..', `.${basename(target)}.${randomUUID().slice(0, 8)}.partial`)
  try {
    await write(partial)
    await rename(partial, target)
  } catch (error) {
    await rm(partial, { force: true })
    throw error
  }
}

export const saveCopy = (source: string, target: string) => whole(target, (path) => copyFile(source, path))
export const saveBytes = (bytes: Buffer, target: string) => whole(target, (path) => writeFile(path, bytes))

/** Copies another host's file here part by part over its own connection, so a large video never sits in memory. */
export async function saveParts(read: ReadPart, target: string): Promise<void> {
  const first = await read(0)
  const parts = fileParts((offset) => (offset === 0 ? Promise.resolve(first) : read(offset)), { size: first.size })
  await whole(target, (path) => pipeline(parts, createWriteStream(path)))
}

/** Streams a file from an address to disk, for a host too old to send it in parts. */
export async function saveDownload(url: string, target: string, get: typeof fetch = fetch): Promise<void> {
  const response = await get(url, { redirect: 'error' })
  if (!response.ok || !response.body) throw new Error(`The host did not send the file (${response.status}).`)
  const expected = Number(response.headers.get('content-length') ?? NaN)
  let received = 0
  await whole(target, async (path) => {
    const body = Readable.fromWeb(response.body as ReadableStream<Uint8Array>)
    body.on('data', (chunk: Buffer) => (received += chunk.length))
    await pipeline(body, createWriteStream(path))
    if (Number.isFinite(expected) && received !== expected) throw new Error('The download stopped early. Try again.')
  })
}
