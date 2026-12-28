import { isUploading } from '@ramu/shared/outbox'
import type { Attachment } from '@ramu/shared/types'
import { arrivedFiles, dropUpload, subscribeUploads, uploadOf } from '../../../composer/uploads'
import { registerWorkspaceCheckpoint } from '../../../workspace/workspaceCheckpoint'
import type { PendingSubmission } from './pendingSubmission'

// Messages sent from this window that have not started for the host yet: their files are still on the way, or a message
// before them waits for its own. They are kept outside the thread's view, so leaving the thread changes nothing.

interface Waiting {
  item: PendingSubmission
  /** Open in the message box to be changed: it waits there however its files get on. */
  held: boolean
  /** Writes the message as it is now to this device's storage. */
  save: (item: PendingSubmission) => void
  release: () => void
}

const waiting = new Map<string, Waiting>()
const listeners = new Set<(id: string, item: PendingSubmission | null) => void>()
const tell = (id: string, item: PendingSubmission | null) => [...listeners].forEach((listener) => listener(id, item))

/** Hears each change to a waiting message, or null once the person cancelled it. */
export const subscribeWaitingSends = (listener: (id: string, item: PendingSubmission | null) => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function addWaitingSend(host: string, item: PendingSubmission, save: Waiting['save']): void {
  waiting.get(item.id)?.release()
  const release = registerWorkspaceCheckpoint(async () => false, host)
  waiting.set(item.id, { item, held: false, save, release })
}

function leave(id: string) {
  waiting.get(id)?.release()
  waiting.delete(id)
}

/** Whether a message can still be changed or cancelled, since nothing of it has gone to the agent. */
export const isWaitingSend = (id: string) => waiting.has(id)

/** Changes a waiting message where it is; false once it is on its way. Files it no longer has stop uploading. */
export function changeWaitingSend(id: string, patch: Partial<PendingSubmission>): boolean {
  const entry = waiting.get(id)
  if (!entry) return false
  if (patch.attachments) dropMissing(entry.item.attachments, patch.attachments)
  entry.item = { ...entry.item, ...patch }
  entry.save(entry.item)
  tell(id, entry.item)
  return true
}

export function holdWaitingSend(id: string, held: boolean): void {
  const entry = waiting.get(id)
  if (!entry || entry.held === held) return
  entry.held = held
  tell(id, entry.item)
}

/** Takes a waiting message back: its uploads stop and the agent never hears of it. False once it is on its way. */
export function cancelWaitingSend(id: string): boolean {
  const entry = waiting.get(id)
  if (!entry) return false
  leave(id)
  dropMissing(entry.item.attachments, [])
  tell(id, null)
  return true
}

/** Stops the uploads of files a message had and no longer has. */
export function dropMissing(before: readonly Attachment[], after: readonly Attachment[]): void {
  for (const file of before) if (isUploading(file) && !after.some((other) => other.id === file.id)) dropUpload(file.id)
}

export type ReadySend = { item: PendingSubmission } | { failed: string } | 'cancelled'

/** Resolves once every file of a message is on the host and it is not open for a change, or one could not get there. */
export function sendReady(id: string): Promise<ReadySend> {
  return new Promise((resolve) => {
    const done = (end: ReadySend) => {
      stopUploads()
      stopChanges()
      leave(id)
      resolve(end)
    }
    let looking = false
    const look = () => {
      if (looking) return
      const entry = waiting.get(id)
      if (!entry) return done('cancelled')
      const before = entry.item.attachments
      const attachments = arrivedFiles(before)
      if (attachments.length !== before.length || attachments.some((file, index) => file.id !== before[index]!.id)) {
        looking = true
        entry.item = { ...entry.item, attachments }
        entry.save(entry.item)
        tell(id, entry.item)
        looking = false
      }
      if (entry.held) return
      const left = attachments.filter(isUploading)
      const failed = left.map((file) => uploadOf(file.id)?.error).find(Boolean)
      if (failed) return done({ failed })
      if (!left.length) done({ item: entry.item })
    }
    const stopUploads = subscribeUploads(look)
    const stopChanges = subscribeWaitingSends((changed) => changed === id && look())
    look()
  })
}
