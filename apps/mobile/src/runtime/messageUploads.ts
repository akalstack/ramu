import { isUploading, uploadId, withUploaded } from '@ramu/shared/outbox'
import type { Attachment } from '@ramu/shared/types'
import { keepAttachment, keepAttachmentPreview } from './attachmentPreviews'
import { dropArriving } from './pendingUploads'
import { isPicture, type PickedFile } from './pickedFiles'
import type { OutboxItem } from './store'

// Files of messages sent while they were still on their way to the host. The message waits in the outbox with a
// stand-in for each (see uploadingFiles) and goes out once the last has arrived.

/** Where a file is on this phone, kept with its message so the upload can start over after a restart. */
export type UploadSource = Pick<PickedFile, 'uri' | 'name' | 'size'>

interface Going {
  file: PickedFile
  /** The message box's own upload of it, when that was under way as the message was sent. */
  underway?: Promise<Attachment>
  arrived?: Attachment
}
const going = new Map<string, Going>()
const listeners = new Set<() => void>()
let count = 0
/** Once there, a picture's bytes are not kept in memory with it. */
function settle(entry: Going, arrived: Attachment) {
  entry.arrived = arrived
  entry.file = { uri: entry.file.uri, name: entry.file.name }
}

/** Hears each file that arrives. */
export const subscribeArrivals = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** What stands for a chosen file in a message until the host has it, showing the phone's own copy of a picture. */
export function standIn(file: PickedFile, underway: Promise<Attachment>): Attachment {
  const id = uploadId(`${Date.now().toString(36)}-${count++}`)
  const picture = isPicture(file)
  const attachment = {
    id,
    name: file.name,
    size: file.size ?? 0,
    mimeType: picture ? 'image/jpeg' : 'application/octet-stream',
    path: '',
  }
  const entry: Going = { file, underway }
  going.set(id, entry)
  underway.then(
    (arrived) => {
      settle(entry, arrived)
      listeners.forEach((listener) => listener())
    },
    // Whoever waits for it says why; until then nobody needs to.
    () => {},
  )
  keepAttachment(attachment)
  if (picture) keepAttachmentPreview(id, file.uri)
  return attachment
}

/** Whether a file still has a message, or a box, that wants it. */
export const isWanted = (id: string) => going.has(id)
export const forgetUploads = (ids: readonly string[] | undefined) =>
  ids?.forEach((id) => {
    const entry = going.get(id)
    if (entry && !entry.arrived) dropArriving(entry.file)
    going.delete(id)
  })

export const arrivedAs = (id: string): Attachment | undefined => going.get(id)?.arrived

/** After a restart, the pictures of waiting messages show from this phone's own copies again. */
export function restoreUploads(outbox: OutboxItem[]): OutboxItem[] {
  for (const item of outbox)
    for (const [id, file] of Object.entries(item.sources ?? {}))
      if (isPicture(file)) keepAttachmentPreview(id, file.uri)
  return outbox
}

/** What the message keeps of its files on this phone; undefined when all of them are on the host. */
export function uploadSources(ids: readonly string[] | undefined): Record<string, UploadSource> | undefined {
  const sources = (ids ?? []).filter(isUploading).flatMap((id) => {
    const file = going.get(id)?.file
    return file ? [[id, { uri: file.uri, name: file.name, size: file.size }] as const] : []
  })
  return sources.length ? Object.fromEntries(sources) : undefined
}

/** The host's ids for a message's files, once all are there; rejects with why one is not. */
export const arrivedIds = (ids: readonly string[] | undefined): Promise<string[]> =>
  Promise.all(
    (ids ?? []).map(async (id) => {
      if (!isUploading(id)) return id
      const underway = going.get(id)?.underway
      if (!underway) throw new Error('This file is no longer on this phone.')
      return (await underway).id
    }),
  )

/**
 * One file of a waiting message, brought to the host: by the upload already under way, or a new one from the phone's
 * copy. A second try never waits for the first one's failure again.
 */
export function bringFile(
  item: Pick<OutboxItem, 'sources'>,
  id: string,
  upload: (file: PickedFile) => Promise<Attachment>,
): Promise<Attachment> {
  const known = going.get(id)
  if (known?.arrived) return Promise.resolve(known.arrived)
  const file = known?.file ?? item.sources?.[id]
  if (!file) return Promise.reject(new Error('This file is no longer on this phone.'))
  const work = known?.underway ?? upload(file)
  const entry: Going = known ?? { file }
  going.set(id, entry)
  delete entry.underway
  return work.then((arrived) => {
    settle(entry, arrived)
    listeners.forEach((listener) => listener())
    return arrived
  })
}

export const uploadsLeft = (item: Pick<OutboxItem, 'attachments'>) => (item.attachments ?? []).filter(isUploading)

/** The outbox with a file that arrived in the place of its stand-in; `null` takes the stand-in out. */
export function withArrival(
  outbox: OutboxItem[],
  itemId: string,
  id: string,
  arrived: Attachment | null,
): OutboxItem[] {
  return outbox.map((item) => {
    if (item.id !== itemId || !item.attachments?.includes(id)) return item
    const { sources: { [id]: _done, ...left } = {}, ...rest } = item
    const files = item.files && withUploaded(item.files, id, arrived)
    return {
      ...rest,
      attachments: item.attachments.flatMap((entry) => (entry === id ? (arrived ? [arrived.id] : []) : [entry])),
      files: files?.length ? files : undefined,
      ...(Object.keys(left).length ? { sources: left } : {}),
    }
  })
}
