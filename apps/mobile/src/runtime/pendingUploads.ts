import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { Attachment } from '@ramu/shared/types'
import type { PickedFile } from './pickedFiles'

/**
 * Attachments on their way to a host, kept per draft outside any screen: leaving the thread while one uploads lets it
 * finish, and coming back shows it still arriving or already attached.
 */
interface Draft {
  busy: boolean
  files: PickedFile[]
  /** Which upload this is: a message sent with these files leaves the draft free for the next one. */
  batch?: object
}

const EMPTY: Draft = { busy: false, files: [] }
const drafts = new Map<string, Draft>()
const receivers = new Map<string, (attachment: Attachment) => void>()
const listeners = new Set<() => void>()

const notify = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const pendingUpload = (owner: string): Draft => drafts.get(owner) ?? EMPTY

/** Claims the draft for one upload at a time; null while another is still on its way there. */
export function beginUpload(owner: string): object | null {
  if (pendingUpload(owner).busy) return null
  const batch = {}
  drafts.set(owner, { busy: true, files: [], batch })
  notify()
  return batch
}

export function setArrivingFiles(owner: string, batch: object, change: (files: PickedFile[]) => PickedFile[]): void {
  const draft = drafts.get(owner)
  if (draft?.batch !== batch) return
  drafts.set(owner, { ...draft, files: change(draft.files) })
  notify()
}

export function endUpload(owner: string, batch: object): void {
  if (drafts.get(owner)?.batch !== batch) return
  drafts.delete(owner)
  notify()
}

/** Files a sent message took along, each with how its upload is told to that message. */
const taken = new Map<PickedFile, { done: (attachment: Attachment) => void; fail: (reason: unknown) => void }>()

/** Hands the files still on their way to the message being sent, and leaves the draft empty for the next one. */
export function takeArriving(owner: string): { file: PickedFile; underway: Promise<Attachment> }[] {
  const { files } = pendingUpload(owner)
  if (!files.length) return []
  drafts.delete(owner)
  notify()
  return files.map((file) => ({
    file,
    underway: new Promise<Attachment>((done, fail) => taken.set(file, { done, fail })),
  }))
}

/** Files whose message was cancelled before their upload began. */
const dropped = new WeakSet<PickedFile>()
export const dropArriving = (file: PickedFile) => void dropped.add(file)
export const isDropped = (file: PickedFile) => dropped.has(file)

/** Tells the message that took a file along that it arrived; false when none did and it is the draft's. */
export function settleArriving(file: PickedFile, attachment: Attachment): boolean {
  const message = taken.get(file)
  message?.done(attachment)
  return taken.delete(file)
}

export function failArriving(file: PickedFile, reason: unknown): boolean {
  const message = taken.get(file)
  message?.fail(reason)
  return taken.delete(file)
}

/**
 * Hands a finished attachment to the composer showing its draft, or to `stored` when none is open, so it is in the draft
 * the next time the person opens it.
 */
export function deliverUpload(owner: string, attachment: Attachment, stored: (attachment: Attachment) => void): void {
  const receive = receivers.get(owner)
  if (receive) receive(attachment)
  else stored(attachment)
}

/** Drafts with `attachment` added to the saved attachments of the draft at `key`, once. */
export function withDraftAttachment(
  drafts: Record<string, string>,
  key: string,
  attachment: Attachment,
): Record<string, string> {
  let saved: Attachment[] = []
  try {
    const parsed: unknown = JSON.parse(drafts[`${key}:attachments`] ?? '[]')
    if (Array.isArray(parsed)) saved = parsed as Attachment[]
  } catch {
    // A damaged entry is replaced by the attachment that just arrived.
  }
  if (saved.some((entry) => entry.id === attachment.id)) return drafts
  return { ...drafts, [`${key}:attachments`]: JSON.stringify([...saved, attachment]) }
}

/** What is still arriving in this draft, and the composer's door for what finishes while it shows the draft. */
export function usePendingUpload(owner: string, receive: (attachment: Attachment) => void): Draft {
  const latest = useRef(receive)
  latest.current = receive
  useEffect(() => {
    const handler = (attachment: Attachment) => latest.current(attachment)
    receivers.set(owner, handler)
    return () => {
      if (receivers.get(owner) === handler) receivers.delete(owner)
    }
  }, [owner])
  const read = useCallback(() => pendingUpload(owner), [owner])
  return useSyncExternalStore(subscribe, read, read)
}
