import { MEDIA_CHUNK_BYTES } from '@ramu/shared/mediaFile'
import { isUnknownMethodError } from '@ramu/shared/chat/bulkModelChange'
import type { MediaChunk } from '@ramu/shared/types'

/** The largest file brought to the window to show. */
export const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024
/** Parts asked for at once, so a file on another host does not wait a round trip for each. */
const AT_ONCE = 4

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))

/**
 * A host file's bytes, fetched in parts over the same calls a phone uses. `whole` reads it in one piece from a host that
 * does not know those calls. A file that changes size on the way is read again from the start.
 */
export async function readFileBytes(
  read: (offset: number) => Promise<MediaChunk>,
  {
    signal,
    limit = MAX_DOCUMENT_BYTES,
    whole,
    onProgress,
  }: {
    signal: AbortSignal
    limit?: number
    whole?: () => Promise<{ url: string }>
    onProgress?: (share: number) => void
  },
): Promise<Uint8Array> {
  for (let attempt = 0; ; attempt += 1) {
    let first: MediaChunk
    try {
      first = await read(0)
    } catch (error) {
      if (!whole || !isUnknownMethodError(error)) throw error
      const { url } = await whole()
      return bytesOf(url.slice(url.indexOf(',') + 1))
    }
    signal.throwIfAborted()
    // Said the way a host says it, so the file tab shows its own words for a file past the limit.
    if (first.size > limit) throw new Error(`Files larger than ${limit / 1024 / 1024} MB cannot be previewed.`)
    const bytes = new Uint8Array(first.size)
    let got = 0
    let changed = false
    const place = (offset: number, chunk: MediaChunk) => {
      const part = bytesOf(chunk.data)
      const expected = Math.min(MEDIA_CHUNK_BYTES, first.size - offset)
      if (chunk.size !== first.size || part.length !== expected) {
        changed = true
        return
      }
      bytes.set(part, offset)
      got += part.length
      onProgress?.(got / first.size)
    }
    place(0, first)
    let next = MEDIA_CHUNK_BYTES
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        while (next < first.size && !changed) {
          const offset = next
          next += MEDIA_CHUNK_BYTES
          const chunk = await read(offset)
          signal.throwIfAborted()
          place(offset, chunk)
        }
      }),
    )
    if (!changed) return bytes
    if (attempt === 2) throw new Error('This file is still being written. Try again in a moment.')
  }
}
