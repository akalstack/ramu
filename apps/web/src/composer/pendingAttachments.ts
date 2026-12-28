import { useEffect, useRef, useState } from 'react'
import type { Attachment } from '@ramu/shared/types'
import type { ArrivingFile } from './Attachments'
import { loadJsonDraft, saveJsonDraft } from './drafts'
import { adoptUpload, uploadArrived, uploadFailed, uploadProgress } from './uploads'
import { uploadId } from '@ramu/shared/outbox'

/**
 * Files on their way to a host, kept per draft outside the composer: leaving the thread while one uploads lets it
 * finish, and coming back shows it still arriving, attached, or failed with Retry.
 */
export interface PendingAttachments {
  /** Uploads still running for this draft. */
  running: number
  files: ArrivingFile[]
}

const EMPTY: PendingAttachments = { running: 0, files: [] }
const drafts = new Map<string, PendingAttachments>()
/** Each arriving file's own bytes, kept until it is attached or removed so a failed one can be tried again. */
const sources = new Map<string, File>()
/** Files a message took with it when it was sent: how each ends is the message's to hear, not the draft's. */
const taken = new Set<string>()
/** Those that reached the host before the rest of their batch, for a message sent in between. */
const early = new Map<string, Attachment>()
const receivers = new Map<string, (files: Attachment[]) => void>()
const listeners = new Set<() => void>()

const notify = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const read = (owner: string) => drafts.get(owner) ?? EMPTY
const write = (owner: string, next: PendingAttachments) => {
  if (!next.running && !next.files.length) drafts.delete(owner)
  else drafts.set(owner, next)
  notify()
}

/** The draft a composer's uploads belong to: a saved draft's key and host, or one composer's own while it shows. */
export const attachmentOwner = (draft: { key: string; host: string } | undefined, fallback: string) =>
  draft ? JSON.stringify([draft.host, draft.key]) : fallback

export function startUpload(owner: string, arriving: { entry: ArrivingFile; file: File }[] = []): void {
  for (const { entry, file } of arriving) sources.set(entry.key, file)
  const current = read(owner)
  write(owner, { running: current.running + 1, files: [...current.files, ...arriving.map((item) => item.entry)] })
}

export function updateArriving(owner: string, key: string, change: Partial<ArrivingFile>): void {
  if (taken.has(key) && change.progress !== undefined) uploadProgress(uploadId(key), change.progress)
  const current = read(owner)
  if (!current.files.some((file) => file.key === key)) return
  write(owner, { ...current, files: current.files.map((file) => (file.key === key ? { ...file, ...change } : file)) })
}

/** Whether a sent message took this file along, so it no longer belongs to the draft. */
export const isTaken = (key: string) => taken.has(key)

/** A file reached the host, or failed to. A message that took it along hears at once, before the rest of its batch. */
export function settleArriving(key: string, end: { attachment: Attachment | null } | { error: string }): void {
  if (taken.has(key)) {
    if ('error' in end) uploadFailed(uploadId(key), end.error)
    else uploadArrived(uploadId(key), end.attachment)
  } else if ('attachment' in end && end.attachment) early.set(key, end.attachment)
}

/**
 * Hands the files still on their way to the message being sent: they leave the draft, and each has a stand-in in the
 * message until it arrives. One that already failed stays in the draft, with its reason and Retry.
 */
export function takeArriving(owner: string, hostId: string): Attachment[] {
  const current = read(owner)
  const going = current.files.filter((file) => !file.error && sources.has(file.key))
  if (!going.length) return []
  const files = going.map((file) => {
    const arrived = early.get(file.key)
    const stand = arrived ?? adoptUpload(hostId, file.key, sources.get(file.key)!, file.preview)
    taken.add(file.key)
    return stand
  })
  write(owner, { ...current, files: current.files.filter((file) => !going.includes(file)) })
  return files
}

/** Ends one upload: files that arrived leave the list, failed ones stay with their reason. */
export function finishUpload(owner: string, keys: readonly string[], failed: ReadonlyMap<string, string>): void {
  const current = read(owner)
  for (const key of keys) {
    if (!failed.has(key) || taken.has(key)) sources.delete(key)
    early.delete(key)
  }
  write(owner, {
    running: Math.max(0, current.running - 1),
    files: current.files.flatMap((file) => {
      if (!keys.includes(file.key)) return [file]
      const error = failed.get(file.key)
      return error ? [{ ...file, error }] : []
    }),
  })
}

export function removeArriving(owner: string, key: string): void {
  sources.delete(key)
  const current = read(owner)
  write(owner, { ...current, files: current.files.filter((file) => file.key !== key) })
}

export const arrivingSource = (key: string) => sources.get(key)

/**
 * Hands finished attachments to the composer showing their draft. With none open they are added to the saved draft,
 * so they are there the next time it opens.
 */
export function deliverAttachments(
  owner: string,
  files: Attachment[],
  draft: { key: string; host: string } | undefined,
): void {
  if (!files.length) return
  const receive = receivers.get(owner)
  if (receive) return receive(files)
  if (!draft) return
  const saved = loadJsonDraft(draft.key, draft.host, isAttachmentList, [])
  const next = [...saved, ...files.filter((file) => !saved.some((entry) => entry.id === file.id))]
  saveJsonDraft(draft.key, draft.host, next, (list) => list.length === 0)
}

/** The same files, in the same order: what a sent message took is cleared from the saved box only while it is still that. */
export const sameFiles = (a: readonly Attachment[], b: readonly Attachment[]) =>
  a.length === b.length && a.every((file, index) => file.id === b[index]!.id)

export const isAttachmentList = (value: unknown): value is Attachment[] =>
  Array.isArray(value) && value.every((file) => typeof (file as { id?: unknown } | null)?.id === 'string')

/** What is still arriving in this draft, and the composer's door for what finishes while it shows the draft. */
export function usePendingAttachments(owner: string, receive: (files: Attachment[]) => void): PendingAttachments {
  const latest = useRef(receive)
  latest.current = receive
  useEffect(() => {
    const handler = (files: Attachment[]) => latest.current(files)
    receivers.set(owner, handler)
    return () => {
      if (receivers.get(owner) === handler) receivers.delete(owner)
    }
  }, [owner])
  // Draws again whenever an upload anywhere moves; reading the registry is cheap.
  const [, redraw] = useState(0)
  useEffect(() => subscribe(() => redraw((count) => count + 1)), [])
  return read(owner)
}
