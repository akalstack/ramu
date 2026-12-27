import { open, stat } from 'node:fs/promises'
import { MEDIA_CHUNK_BYTES } from '@ramu/shared/mediaFile'
import type { MediaChunk } from '@ramu/shared/types'

/** Up to `MEDIA_CHUNK_BYTES` of the file at `path` from `offset`, base64; empty at or past the end. */
export async function readMediaChunk(path: string, offset: number): Promise<MediaChunk> {
  const handle = await open(path, 'r')
  try {
    const { size, mtimeMs } = await stat(path)
    const buffer = Buffer.alloc(MEDIA_CHUNK_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, MEDIA_CHUNK_BYTES, offset)
    return { data: buffer.subarray(0, bytesRead).toString('base64'), size, modifiedAt: Math.round(mtimeMs) }
  } finally {
    await handle.close()
  }
}
