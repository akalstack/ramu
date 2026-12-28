import { createReadStream } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { pipeline } from 'node:stream'

/** Sends a file, or the part of it a player seeks to. The file is closed as soon as the player leaves. */
export function sendFile(
  req: IncomingMessage,
  res: ServerResponse,
  file: { path: string; size: number; mimeType: string; cache: string; download?: boolean },
): void {
  const { size } = file
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  let start = 0
  let end = size - 1
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1])
      if (range[2]) end = Math.min(Number(range[2]), size - 1)
    } else start = Math.max(0, size - Number(range[2]))
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()
      return
    }
  }
  const partial = !!range && (!!range[1] || !!range[2])
  res.writeHead(partial ? 206 : 200, {
    // A file to be saved is never handed over as something to open: an attached page would run as this host's own.
    ...(file.download
      ? { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment' }
      : { 'Content-Type': file.mimeType }),
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': String(end - start + 1),
    'Accept-Ranges': 'bytes',
    'Cache-Control': file.cache,
    ...(partial ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
  })
  if (req.method === 'HEAD' || !size) res.end()
  else pipeline(createReadStream(file.path, { start, end }), res, () => {})
}
