import { fromBase64 } from '@ramu/shared/accountCrypto'
import type { MediaChunk } from '@ramu/shared/types'

/**
 * Copies a host file to this phone in parts, so a long video or a big PDF is never held whole in memory: each part is
 * asked for, decoded and written before the next. The parts travel as ordinary calls on the host connection, so they
 * are sealed or not exactly as every other call is. Returns the bytes copied.
 */
export async function copyInParts({
  read,
  append,
  onProgress,
  signal,
}: {
  read: (offset: number) => Promise<MediaChunk>
  append: (bytes: Uint8Array) => Promise<void> | void
  onProgress?: (copied: number, size: number) => void
  signal?: AbortSignal
}): Promise<number> {
  let offset = 0
  let size = -1
  for (;;) {
    if (signal?.aborted) throw new DOMException('The copy was stopped.', 'AbortError')
    const part = await read(offset)
    // The size the host first gave: a file that changes underneath must not move the goalposts.
    if (size < 0) size = part.size
    const bytes = part.data ? fromBase64(part.data) : new Uint8Array()
    if (!bytes.length) break
    await append(bytes)
    offset += bytes.length
    onProgress?.(offset, size)
    if (offset >= size) break
  }
  // A file that shrank or grew while it was read is not a copy of anything.
  if (offset !== Math.max(size, 0)) throw new Error('The file changed while it was being copied. Try again.')
  return offset
}

/** Whether a host answered "no such call", as one that has not been updated to this one does. */
export const unknownCall = (error: unknown) => /\bUnknown method\b/.test(error instanceof Error ? error.message : '')
