import { useEffect, useState } from 'react'
import { isUploading } from '@ramu/shared/outbox'
import type { Attachment } from '@ramu/shared/types'
import { attachmentPreview } from '../runtime/attachmentPreviews'
import { useStore } from '../runtime/store'

/** A picture's thumbnail: the phone's own copy of one it just sent, else the computer's. */
export function useAttachmentThumbnail(file: Attachment, computerId: string) {
  const store = useStore()
  const image = file.mimeType.startsWith('image/')
  // A picture this phone just sent shows from its own copy, without waiting for the host's thumbnail.
  const [uri, setUri] = useState<string | null>(() => attachmentPreview(file.id))
  // The host has no thumbnail to give: only then does a picture show as a file chip.
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!image || uri || isUploading(file) || !store.isOnline(computerId)) return
    let alive = true
    setFailed(false)
    void store.invoke(computerId, 'attachments.preview', file.id).then(
      (value) => {
        if (!alive) return
        setUri(value)
        setFailed(!value)
      },
      () => {
        if (alive) setFailed(true)
      },
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [file.id, image, computerId] by design; the values it reads beyond these are current as of that run
  }, [file.id, image, computerId])
  return { image, uri, failed }
}
