import type { RamuBridge } from '@ramu/shared/api'
import type { Attachment } from '@ramu/shared/types'

/** The most base64 the host takes for a file in one call. */
const WHOLE_CHARS = 13_400_000
/** A multiple of four, so each part is base64 on its own. */
const PART_CHARS = 4_000_000

/** Sends a file to the host, a large one (a video or a 3D model) in parts as the phone does. */
export async function sendAttachment(
  invoke: RamuBridge['invoke'],
  file: File,
  encoded: string,
  /** Hears how much of a file sent in parts the host has, from 0 to 1. */
  onProgress?: (progress: number) => void,
): Promise<Attachment> {
  if (encoded.length <= WHOLE_CHARS) return invoke('attachments.add', file.name, encoded)
  const token = await invoke('attachments.begin', file.name, file.size)
  for (let index = 0; index * PART_CHARS < encoded.length; index++) {
    await invoke('attachments.part', token, index, encoded.slice(index * PART_CHARS, (index + 1) * PART_CHARS))
    onProgress?.(Math.min(1, ((index + 1) * PART_CHARS) / encoded.length))
  }
  return invoke('attachments.finish', token)
}
