// Files on another host, read in parts over the calls that host already answers, so they are sealed with everything
// else on that connection. Only a few parts are ever held, however large the file is.
import { MEDIA_CHUNK_BYTES } from '@ramu/shared/mediaFile'
import { playableMedia } from '@ramu/shared/playableMedia'
import type { MediaChunk } from '@ramu/shared/types'

export type ReadPart = (offset: number) => Promise<MediaChunk>

/** Parts asked for ahead of the one being used, so a far host does not cost a round trip for each. */
const AHEAD = 4

/** The bytes of a file from `start` up to `end`, in order. Stops asking once the caller stops reading. */
export async function* fileParts(
  read: ReadPart,
  { size, start = 0, end = size }: { size: number; start?: number; end?: number },
): AsyncGenerator<Buffer, void> {
  const asked: { offset: number; part: Promise<MediaChunk> }[] = []
  let next = start
  const ask = () => {
    while (asked.length < AHEAD && next < end) {
      const part = read(next)
      // One that fails after the caller left has nobody to tell; the loop below reports the others.
      part.catch(() => {})
      asked.push({ offset: next, part })
      next += MEDIA_CHUNK_BYTES
    }
  }
  ask()
  for (let first = asked.shift(); first; first = asked.shift()) {
    const { data, size: now } = await first.part
    const bytes = Buffer.from(data, 'base64')
    if (now !== size || bytes.length !== Math.min(MEDIA_CHUNK_BYTES, size - first.offset))
      throw new Error('The file changed while it was being read. Try again.')
    ask()
    yield bytes.subarray(0, end - first.offset)
  }
}

export const MEDIA_SCHEME = 'ramu-media'

/** The host and attachment a `ramu-media://attachment/<host>/<id>?type=<mime>` address names, or null. */
export function parseMediaUrl(address: string): { hostId: string; id: string; mimeType: string } | null {
  const url = URL.canParse(address) ? new URL(address) : null
  const [, hostId, id, ...rest] = url?.pathname.split('/') ?? []
  const mimeType = url?.searchParams.get('type') ?? ''
  if (url?.protocol !== `${MEDIA_SCHEME}:` || !hostId || !id || rest.length) return null
  // It is only ever something to play, never a page or a script.
  if (!playableMedia(mimeType) || !/^[\w.+-]+\/[\w.+-]+$/.test(mimeType)) return null
  return { hostId: decodeURIComponent(hostId), id, mimeType }
}

/** Answers a player's request for a file on another host, with byte ranges so it can seek without a download. */
export async function mediaResponse(range: string | null, mimeType: string, read: ReadPart): Promise<Response> {
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? '')
  const from = asked?.[1] ? Number(asked[1]) : 0
  // The first part tells the file's size, and is where most requests start.
  const first = await read(from)
  const { size } = first
  let start = from
  let end = size
  if (asked?.[1]) end = asked[2] ? Math.min(Number(asked[2]) + 1, size) : size
  else if (asked?.[2]) start = Math.max(0, size - Number(asked[2]))
  if (start >= end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  const parts = fileParts((offset) => (offset === from ? Promise.resolve(first) : read(offset)), { size, start, end })
  return new Response(
    new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          try {
            const { value, done } = await parts.next()
            if (done) controller.close()
            else controller.enqueue(new Uint8Array(value))
          } catch (error) {
            controller.error(error)
          }
        },
        async cancel() {
          await parts.return()
        },
      },
      { highWaterMark: 1 },
    ),
    {
      status: asked ? 206 : 200,
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(end - start),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...(asked ? { 'Content-Range': `bytes ${start}-${end - 1}/${size}` } : {}),
      },
    },
  )
}
