import type { Attachment, QueuedMessage } from '../types'
import { sameAttachments, visibleMessage } from './visibleMessage'

/** A waiting message open in the message box, as it was when it was opened. */
export interface OpenedMessage {
  id: string
  raw: string
  files: readonly Attachment[]
}

/** What a message box holds. */
export interface BoxContent {
  text: string
  files: Attachment[]
}

export type WaitingMessage = Pick<QueuedMessage, 'id' | 'text' | 'attachments' | 'held'>

const fileIds = (files: readonly { id: string }[] = []) => files.map((file) => file.id)

/** Whether `box` still holds the message as `text` and `files` have it. */
export function editUnchanged(box: BoxContent, text: string, files: readonly { id: string }[] = []): boolean {
  return box.text.trim() === visibleMessage(text).trim() && sameAttachments(files, fileIds(box.files))
}

/**
 * Why an open message can no longer be saved over: it left the queue (`gone`), or another device saved it first
 * (`changed`). Null while it waits as it was opened.
 */
export function editOvertaken(opened: OpenedMessage, waiting: readonly WaitingMessage[]): 'gone' | 'changed' | null {
  const now = waiting.find((message) => message.id === opened.id)
  if (!now) return 'gone'
  return now.text === opened.raw && sameAttachments(opened.files, fileIds(now.attachments)) ? null : 'changed'
}

/** What the box holds after an edit that could not be saved: the person's changes above what they had typed before. */
export function withUnsaved(aside: BoxContent, unsaved: BoxContent): BoxContent {
  return {
    text: [unsaved.text, aside.text].filter((text) => text.trim()).join('\n\n'),
    files: [...unsaved.files, ...aside.files.filter((file) => !unsaved.files.some((entry) => entry.id === file.id))],
  }
}

/**
 * Ends an overtaken edit without losing anything: what the box holds next, and the sentence that says what happened.
 * Changes the person did not make, or that the message already has, are not put back.
 */
export function endOvertakenEdit(
  opened: OpenedMessage,
  waiting: readonly WaitingMessage[],
  box: BoxContent,
  aside: BoxContent,
): { box: BoxContent; notice: string | null } {
  const now = waiting.find((message) => message.id === opened.id)
  if (now && editUnchanged(box, now.text, now.attachments)) return { box: aside, notice: null }
  if (editUnchanged(box, opened.raw, opened.files))
    return {
      box: aside,
      notice: now
        ? 'That message was changed on another device.'
        : 'That message was already sent or removed, so it can no longer be edited.',
    }
  return {
    box: withUnsaved(aside, box),
    notice: now
      ? 'That message was changed on another device. Your changes are in the message box.'
      : 'That message was already sent or removed. Your changes are in the message box.',
  }
}
