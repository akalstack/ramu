/**
 * Attached pictures as `data:` addresses, by host and attachment id. The message box keeps the copy it read before
 * uploading, which is byte for byte what the host serves back, so the box, the message on its way, the host's copy of
 * it and the viewer show the picture at once instead of waiting on the host. One fetched from the host is kept too, so
 * a message drawn again (its sending copy replaced by the host's) does not blink. Bounded by size, oldest first out.
 */
const LIMIT = 96 * 1024 * 1024
const images = new Map<string, string>()
const loading = new Map<string, Promise<string | null>>()
let total = 0

const keyOf = (hostId: string, id: string) => `${hostId}\n${id}`

function drop(key: string) {
  const source = images.get(key)
  if (source === undefined) return
  images.delete(key)
  total -= source.length
}

export function keepAttachmentImage(hostId: string, id: string, source: string) {
  const key = keyOf(hostId, id)
  drop(key)
  if (source.length > LIMIT) return
  images.set(key, source)
  total += source.length
  for (const oldest of images.keys()) {
    if (total <= LIMIT) break
    drop(oldest)
  }
}

/** The kept picture, if any; reading it makes it the last to be let go. */
export function attachmentImage(hostId: string, id: string): string | undefined {
  const key = keyOf(hostId, id)
  const source = images.get(key)
  if (source === undefined) return undefined
  images.delete(key)
  images.set(key, source)
  return source
}

/** A kept picture that would not draw is fetched from the host again next time. */
export function forgetAttachmentImage(hostId: string, id: string) {
  drop(keyOf(hostId, id))
}

/** The kept picture, or the host's preview fetched once however many places ask for it at the same time. */
export function loadAttachmentImage(
  hostId: string,
  id: string,
  preview: () => Promise<string | null>,
): Promise<string | null> {
  const kept = attachmentImage(hostId, id)
  if (kept) return Promise.resolve(kept)
  const key = keyOf(hostId, id)
  const pending = loading.get(key)
  if (pending) return pending
  const request = preview()
    .then((source) => {
      if (source) keepAttachmentImage(hostId, id, source)
      return source
    })
    .finally(() => loading.delete(key))
  loading.set(key, request)
  return request
}
