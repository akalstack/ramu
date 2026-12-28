// Files of messages already sent, on their way to the host. They belong to the message and not to a message box or a
// thread's view, so leaving either lets them finish.
import { useCallback, useSyncExternalStore } from 'react'
import type { RamuBridge } from '@ramu/shared/api'
import { isUploading, uploadId, withUploaded } from '@ramu/shared/outbox'
import type { Attachment } from '@ramu/shared/types'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { registerWorkspaceCheckpoint } from '../workspace/workspaceCheckpoint'
import { keepAttachmentImage } from './attachmentImages'
import { readDataUrl } from './readDataUrl'
import { sendAttachment } from './sendAttachment'
import { forgetBytes, keepBytes, readBytes } from './uploadBytes'

export interface Upload {
  id: string
  hostId: string
  name: string
  isImage: boolean
  /** How much of it the host has, from 0 to 1; absent while that is not known. */
  progress?: number
  /** Why it did not reach the host. */
  error?: string
  /** The host's own copy once it is there; null when there turned out to be nothing to attach. */
  arrived?: Attachment | null
}

const uploads = new Map<string, Upload>()
/** The bytes of one still on its way or failed, so it can be tried again without reading the disk. */
const files = new Map<string, File>()
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((listener) => listener())

export const subscribeUploads = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const uploadOf = (id: string) => uploads.get(id)

/** An update or a sleeping window waits while files are on their way. */
const busy = new Map<string, () => void>()
function markBusy(id: string, hostId: string | null) {
  busy.get(id)?.()
  busy.delete(id)
  if (hostId !== null)
    busy.set(
      id,
      registerWorkspaceCheckpoint(async () => false, hostId),
    )
}

function change(id: string, next: Partial<Upload>) {
  const current = uploads.get(id)
  // One let go of meanwhile (its message was cancelled) no longer matters to anyone.
  if (!current) return
  uploads.set(id, { ...current, ...next })
  notify()
}

/** Takes over a file a message box was sending, with what stands for it in the message until it arrives. */
export function adoptUpload(hostId: string, key: string, file: File, preview?: string): Attachment {
  const id = uploadId(key)
  const mimeType = file.type || 'application/octet-stream'
  uploads.set(id, { id, hostId, name: file.name, isImage: mimeType.startsWith('image/') })
  files.set(id, file)
  markBusy(id, hostId)
  if (preview) keepAttachmentImage(hostId, id, preview)
  void keepBytes(id, file)
  notify()
  return { id, name: file.name, size: file.size, mimeType, path: '' }
}

export const uploadProgress = (id: string, progress: number) => change(id, { progress })

export function uploadArrived(id: string, arrived: Attachment | null) {
  markBusy(id, null)
  files.delete(id)
  void forgetBytes(id)
  change(id, { arrived, error: undefined, progress: undefined })
}

export function uploadFailed(id: string, error: string) {
  markBusy(id, null)
  change(id, { error, progress: undefined })
}

/** Lets go of a file whose message was cancelled, or went on without it. */
export function dropUpload(id: string) {
  markBusy(id, null)
  files.delete(id)
  void forgetBytes(id)
  if (uploads.delete(id)) notify()
}

/** A message's files with every one that arrived in place of its stand-in. */
export const arrivedFiles = (attachments: readonly Attachment[]): Attachment[] =>
  attachments.reduce<Attachment[]>(
    (list, file) => {
      const arrived = isUploading(file) ? uploads.get(file.id)?.arrived : undefined
      return arrived === undefined ? list : withUploaded(list, file.id, arrived)
    },
    [...attachments],
  )

/** How long a file waits for a lost connection to come back before it counts as failed, and how often it is tried. */
const RECONNECT_MS = 60_000
const ATTEMPTS = 4
const lost = (error: unknown) =>
  /connection|disconnected|not connected|offline|unreachable|not reachable|did not answer|timed? ?out|socket/i.test(
    error instanceof Error ? error.message : String(error),
  )

/** Why a file did not reach the host, in words. Nothing was sent, so a lost connection says no more than that. */
export const uploadReason = (error: unknown) =>
  lost(error) ? t('The connection to the host was lost.') : errorText(error)

/**
 * Sends one file, going on by itself after a short loss of the connection. `online` resolves true once the host can be
 * reached, or false when it stayed away.
 */
export async function sendWithRetry(
  send: () => Promise<Attachment>,
  online: (withinMs: number) => Promise<boolean>,
  wanted: () => boolean = () => true,
): Promise<Attachment> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await send()
    } catch (error) {
      if (attempt >= ATTEMPTS || !lost(error) || !wanted() || !(await online(RECONNECT_MS))) throw error
    }
  }
}

type Invoke = RamuBridge['invoke']

/** Sends a message's file again: one that failed, or one the app closed on. `invoke` calls the file's host. */
export async function resumeUpload(
  hostId: string,
  file: Attachment,
  invoke: Invoke,
  online: (withinMs: number) => Promise<boolean>,
): Promise<void> {
  const known = uploads.get(file.id)
  if (known && (known.arrived !== undefined || !known.error)) return
  uploads.set(file.id, {
    id: file.id,
    hostId,
    name: file.name,
    isImage: file.mimeType.startsWith('image/'),
  })
  markBusy(file.id, hostId)
  notify()
  try {
    const kept = files.get(file.id) ?? (await readBytes(file.id))
    if (!kept) throw new Error(t('{0} is no longer on this device.', { 0: file.name }))
    files.set(file.id, kept)
    const source = await readDataUrl(kept)
    if (file.mimeType.startsWith('image/')) keepAttachmentImage(hostId, file.id, source)
    const encoded = source.split(',')[1]!
    const arrived = await sendWithRetry(
      () => sendAttachment(invoke, kept, encoded, (progress) => uploadProgress(file.id, progress)),
      online,
      () => uploads.has(file.id),
    )
    if (arrived.mimeType.startsWith('image/'))
      keepAttachmentImage(hostId, arrived.id, `data:${arrived.mimeType};base64,${encoded}`)
    uploadArrived(file.id, arrived)
  } catch (error) {
    uploadFailed(file.id, uploadReason(error))
  }
}

/** Whether every file is there, or why one is not; waits while any is on its way. */
export function uploadsSettled(attachments: readonly Attachment[], signal?: AbortSignal): Promise<Attachment[]> {
  return new Promise((resolve, reject) => {
    const look = () => {
      const now = arrivedFiles(attachments)
      const left = now.filter(isUploading)
      const failed = left.find((file) => uploads.get(file.id)?.error || !uploads.has(file.id))
      if (left.length && !failed && !signal?.aborted) return
      stop()
      signal?.removeEventListener('abort', look)
      if (!left.length) resolve(now)
      else reject(new Error((failed && uploads.get(failed.id)?.error) ?? t('The upload was cancelled.')))
    }
    const stop = subscribeUploads(look)
    signal?.addEventListener('abort', look)
    look()
  })
}

/** Which of a message's files is on its way; null once all are there. */
export function useUploadStep(attachments: readonly Attachment[]) {
  const total = attachments.filter(isUploading).length
  const read = () => arrivedFiles(attachments).filter(isUploading).length
  const left = useSyncExternalStore(subscribeUploads, read, read)
  return left ? { at: total - left + 1, total } : null
}

/** Those of a message's files that did not reach the host. */
export function useFailedUploads(attachments: readonly Attachment[]): Attachment[] {
  const read = () => attachments.flatMap((file) => (uploads.get(file.id)?.error ? [file.id] : [])).join('\n')
  const failed = useSyncExternalStore(subscribeUploads, read, read)
  return failed ? attachments.filter((file) => failed.split('\n').includes(file.id)) : []
}

export function useUpload(id: string): Upload | undefined {
  const read = useCallback(() => uploads.get(id), [id])
  return useSyncExternalStore(subscribeUploads, read, read)
}
