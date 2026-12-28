// Host files a browser opens, as mediaKeep.ts keeps them on a phone. The parts arrive over the encrypted connection and
// stay in this tab as `blob:` addresses, which a player seeks in freely; nothing is asked of the network by address,
// and closing the tab drops them.
import { mediaTypeOfName } from '@ramu/shared/mediaFile'
import type { MediaChunk } from '@ramu/shared/types'
import { copyInParts } from './mediaCopy'
import type { CopyOf } from './mediaSource'
import { saveInBrowser } from './saveInBrowser'

/** The copies kept for opening; the oldest go first once there are more than this. */
const KEPT = 6
const kept = new Map<string, { url: string; size: number; modifiedAt?: number }>()

/** A picture, sound, film or PDF as its own type, and anything else as bytes to save: a page or script never opens here. */
const blobType = (name: string) => {
  const type = mediaTypeOfName(name) ?? ''
  return /^(audio|video)\/|^image\/(?!svg)|^application\/pdf$/.test(type) ? type : 'application/octet-stream'
}

function keep(key: string, parts: BlobPart[], name: string, modifiedAt?: number): string {
  const blob = new Blob(parts, { type: blobType(name) })
  const url = URL.createObjectURL(blob)
  const before = kept.get(key)
  if (before) URL.revokeObjectURL(before.url)
  kept.delete(key)
  kept.set(key, { url, size: blob.size, modifiedAt })
  for (const [oldest, entry] of kept) {
    if (kept.size <= KEPT) break
    URL.revokeObjectURL(entry.url)
    kept.delete(oldest)
  }
  return url
}

export async function keepMedia({
  name,
  copyOf,
  read,
  onProgress,
  signal,
}: {
  name: string
  copyOf: CopyOf
  read: (offset: number) => Promise<MediaChunk>
  onProgress?: (copied: number, size: number) => void
  signal?: AbortSignal
}): Promise<string> {
  const before = kept.get(copyOf.id)
  if (before && copyOf.fixed) return before.url
  if (before?.modifiedAt !== undefined) {
    const now = await read(before.size)
    if (before.size === now.size && before.modifiedAt === now.modifiedAt) return before.url
  }
  let modifiedAt: number | undefined
  const parts: Blob[] = []
  // Each part becomes a blob of its own as it arrives, which the browser may move out of memory.
  await copyInParts({
    read: async (offset) => {
      const part = await read(offset)
      modifiedAt = part.modifiedAt
      return part
    },
    append: (bytes) => void parts.push(new Blob([bytes as Uint8Array<ArrayBuffer>])),
    onProgress,
    signal,
  })
  return keep(copyOf.id, parts, name, modifiedAt)
}

/** A copy in this tab lasts as long as the tab. */
export const stillKept = (_uri: string): boolean => true

export async function shareMedia(uri: string, name: string): Promise<boolean> {
  saveInBrowser(uri, name)
  return true
}

export async function keepDataUrl(name: string, copyOf: CopyOf, dataUrl: string): Promise<string> {
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (char) => char.charCodeAt(0))
  return keep(copyOf.id, [bytes], name)
}

export async function keepDownload(): Promise<string> {
  throw new Error('Update Ramu on the host to open this file over its encrypted connection.')
}
