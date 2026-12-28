import { toBase64 } from '@ramu/shared/accountCrypto'
import { translate } from '@ramu/shared/i18n'
import type { Attachment } from '@ramu/shared/types'
import { keepAttachment, keepAttachmentPreview } from './attachmentPreviews'
import type { PickedFile } from './pickedFiles'
import { openPicked, pickedBase64 } from './readPicked'
import type { useStore } from './store'

/** Sends a chosen file to a host, whole or in parts, and keeps what it is for the message it goes with. */
export async function uploadFile(
  store: Pick<ReturnType<typeof useStore>, 'invoke' | 'language'>,
  computerId: string,
  asset: PickedFile,
): Promise<Attachment> {
  const say = (text: string) => translate(store.language, text)
  const limit = LARGE_ATTACHMENT.test(asset.name) ? 100_000_000 : 10_000_000
  if ((asset.size ?? 0) > limit)
    throw new Error(
      limit > 10_000_000 ? say('Videos must be 100 MB or smaller.') : say('Attachments must be 10 MB or smaller.'),
    )
  // A file too large for one request (a video, mostly) goes to the host in parts, as it is read from storage.
  if (!asset.base64 && (asset.size ?? 0) > PART_BYTES) {
    const size = asset.size!
    const token = await store.invoke(computerId, 'attachments.begin', asset.name, size)
    const parts = await openPicked(asset)
    try {
      for (let index = 0, sent = 0; sent < size; index++) {
        const bytes = await parts.read(Math.min(PART_BYTES, size - sent))
        if (!bytes.length) throw new Error(say('The file changed while it was being sent.'))
        await store.invoke(computerId, 'attachments.part', token, index, toBase64(bytes))
        sent += bytes.length
      }
    } finally {
      parts.close()
    }
    const added = await store.invoke(computerId, 'attachments.finish', token)
    keepAttachment(added)
    return added
  }
  const base64 = asset.base64 ?? (await pickedBase64(asset))
  if (base64.length > 13_400_000) throw new Error(say('Attachments must be 10 MB or smaller.'))
  const added = await store.invoke(computerId, 'attachments.add', asset.name, base64)
  // The phone's own copy of a picture stands in as its thumbnail, here and in the sent message.
  if (added.mimeType.startsWith('image/')) keepAttachmentPreview(added.id, asset.uri)
  keepAttachment(added)
  return added
}

/** Videos and 3D models may run to 100 MB on the host; other files to 10 MB. */
const LARGE_ATTACHMENT = /\.(mov|mp4|m4v|webm|glb|gltf)$/i
/** Each part of a large upload, under the host's limit for one part. */
const PART_BYTES = 4_000_000
