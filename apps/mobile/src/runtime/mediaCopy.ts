import { fromBase64 } from '@ramu/shared/accountCrypto'
import type { MediaChunk } from '@ramu/shared/types'

/** The file on the host is no longer the one being copied, so what arrived is a copy of nothing. */
export class FileChangedError extends Error {
  constructor() {
    super('The file changed while it was being copied. Try again.')
  }
}

export const stopped = () => new DOMException('The copy was stopped.', 'AbortError')

/** `work`, given up on as soon as `signal` says so: a part a slow host still owes must not hold up the next copy. */
function unlessStopped<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(stopped())
    if (signal.aborted) stop()
    signal.addEventListener('abort', stop)
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

/**
 * Copies a host file to this phone in parts, so a long video or a big PDF is never held whole in memory: each part is
 * asked for, decoded and written before the next. The parts travel as ordinary calls on the host connection, so they
 * are sealed or not exactly as every other call is. `from` carries on a copy that stopped there, and `first` is the
 * part at that place when it is already here. Returns the size of the whole file.
 */
export async function copyInParts({
  read,
  append,
  onProgress,
  signal,
  from = 0,
  first,
}: {
  read: (offset: number) => Promise<MediaChunk>
  append: (bytes: Uint8Array) => Promise<void> | void
  onProgress?: (copied: number, size: number) => void
  signal?: AbortSignal
  from?: number
  first?: MediaChunk
}): Promise<number> {
  let offset = from
  let start = first
  for (;;) {
    if (signal?.aborted) throw stopped()
    const part: MediaChunk = offset === from && first ? first : await unlessStopped(read(offset), signal)
    // The size the host first gave: a file that changes underneath must not move the goalposts.
    start ??= part
    if (part.modifiedAt !== start.modifiedAt) throw new FileChangedError()
    const bytes = part.data ? fromBase64(part.data) : new Uint8Array()
    if (!bytes.length) break
    await append(bytes)
    offset += bytes.length
    onProgress?.(offset, start.size)
    if (offset >= start.size) break
  }
  // A file that shrank or grew while it was read is not a copy of anything.
  if (offset !== start.size) throw new FileChangedError()
  return offset
}

/** Whether a host answered "no such call", as one that has not been updated to this one does. */
export const unknownCall = (error: unknown) => /\bUnknown method\b/.test(error instanceof Error ? error.message : '')
