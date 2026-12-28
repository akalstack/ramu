// Messages and new threads written on a device while their host is unreachable wait there, oldest first, and go out
// in order once it answers. The desktop and the phone keep their own outboxes but share this rule for what goes next.

import type { Attachment } from './types'

// A message can be sent while its files are still on their way to the host. Until one arrives, the message holds a
// stand-in for it: an attachment with an id of this device's own, replaced by the host's once the file is there. The
// message goes to the agent only when none is left, so it always arrives whole.

const PREFIX = 'upload:'

/** The id a file has on this device until the host gives it one. */
export const uploadId = (key: string) => PREFIX + key

/** Whether a file, or the one with this id, has not reached the host yet. */
export const isUploading = (file: string | { id: string }) =>
  (typeof file === 'string' ? file : file.id).startsWith(PREFIX)

/** A message's files with one that arrived in the place of its stand-in; null takes the stand-in out. */
export const withUploaded = (files: readonly Attachment[], id: string, arrived: Attachment | null): Attachment[] =>
  files.flatMap((file) => (file.id === id ? (arrived ? [arrived] : []) : [file]))

/** Which file of a message is on its way, of how many had to go: "uploading 1 of 3". Null once all are there. */
export function uploadStep(
  files: readonly (string | { id: string })[] | undefined,
  total: number | undefined,
): { at: number; total: number } | null {
  const left = files?.filter(isUploading).length ?? 0
  if (!left) return null
  const all = Math.max(total ?? left, left)
  return { at: all - left + 1, total: all }
}

interface Queued {
  /** Absent or `waiting` may be sent; anything else (being sent, failed, in doubt, held for review) may not. */
  state?: string
  /** Open in the message box to be changed: it waits in its place, and the entries behind it wait for it. */
  held?: boolean
  /** Its files. While one is still on its way to the host the message waits in its place, so it never goes in parts. */
  attachments?: readonly (string | { id: string })[]
}

const sendable = (item: Queued) =>
  !item.held && (item.state === undefined || item.state === 'waiting') && !item.attachments?.some(isUploading)

/**
 * The next entry of one group (a thread, a host) that may be sent. A group goes strictly in order: its first entry
 * that is not `done` goes next when it is waiting, and one in front that is being sent, failed or in doubt holds the
 * rest back so nothing overtakes it.
 */
export function nextToSend<T extends Queued>(
  items: readonly T[],
  inGroup: (item: T) => boolean,
  done: (item: T) => boolean = () => false,
): T | undefined {
  const first = items.find((item) => inGroup(item) && !done(item))
  return first && sendable(first) ? first : undefined
}

/** The oldest entry that may be sent across every group, each group held back as `nextToSend` holds it. */
export function nextToSendAcross<T extends Queued>(
  items: readonly T[],
  groupOf: (item: T) => string,
  done: (item: T) => boolean = () => false,
): T | undefined {
  const seen = new Set<string>()
  for (const item of items) {
    if (done(item)) continue
    const group = groupOf(item)
    if (seen.has(group)) continue
    seen.add(group)
    if (sendable(item)) return item
  }
  return undefined
}

/** Words whose send failed go back above anything typed since, so neither is lost. */
export const putBackUnsent = (typed: string, unsent: string) => (typed.trim() ? `${unsent}\n\n${typed}` : unsent)
