import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { stat } from 'node:fs/promises'
import { sendFile } from '../fileRange'

/** Where a phone's player fetches a video or audio file of a folder: `/files/stream/<token>`. */
export const FILE_STREAM_PATH = '/files/stream/'

/** An address nothing has asked for in this long is gone; a player that pauses longer asks for a new one. */
const IDLE_MS = 30 * 60_000
/** However much it is used, an address ends after this. */
const LONGEST_MS = 12 * 60 * 60_000

interface Stream {
  mimeType: string
  /** The file's path, checked again for every request as each read of a file is. */
  resolve: () => Promise<string>
  until: number
  ends: number
}
const streams = new Map<string, Stream>()

/** An unguessable address for one file to play, so the player needs no device sign-in to use it. */
export function fileStreamAddress(mimeType: string, resolve: () => Promise<string>): string {
  const now = Date.now()
  for (const [token, entry] of streams) if (entry.until <= now) streams.delete(token)
  const token = randomUUID()
  streams.set(token, { mimeType, resolve, until: now + IDLE_MS, ends: now + LONGEST_MS })
  return `${FILE_STREAM_PATH}${token}`
}

/** Serves a file by its address, with byte ranges. Answers only that path; false for any other request. */
export function serveFileStream(req: IncomingMessage, res: ServerResponse): boolean {
  const path = (req.url ?? '').split('?')[0] ?? ''
  if (!path.startsWith(FILE_STREAM_PATH) || (req.method !== 'GET' && req.method !== 'HEAD')) return false
  void serve(req, res, path.slice(FILE_STREAM_PATH.length))
  return true
}

async function serve(req: IncomingMessage, res: ServerResponse, token: string) {
  const now = Date.now()
  const entry = streams.get(token)
  if (!entry || entry.until <= now) return void res.writeHead(404, { 'Cache-Control': 'no-store' }).end()
  entry.until = Math.min(now + IDLE_MS, entry.ends)
  try {
    const file = await entry.resolve()
    const found = await stat(file)
    if (!found.isFile()) throw new Error('Not a file')
    sendFile(req, res, { path: file, size: found.size, mimeType: entry.mimeType, cache: 'no-store' })
  } catch {
    // Deleted, moved, or no longer a file this thread may read.
    res.writeHead(404, { 'Cache-Control': 'no-store' }).end()
  }
}
