import { useEffect, useRef, useState } from 'react'
import type { Attachment, QueuedMessage } from '@ramu/shared/types'
import {
  editOvertaken,
  editUnchanged,
  endOvertakenEdit,
  withUnsaved,
  type BoxContent,
  type OpenedMessage,
} from '@ramu/shared/chat/queuedEdit'
import { replaceVisibleMessage, sameAttachments, visibleMessage } from '@ramu/shared/chat/visibleMessage'

/** Opens a queued message or waiting steer in the message box; the host holds it there until it is saved or cancelled. */
export interface QueuedEdit {
  hold: (id: string, held: boolean) => void
  open: (message: QueuedMessage) => void
  /** The message open in the message box, if any. */
  editingId: string | null
}

/**
 * Editing a queued message in the message box rather than in its row. The box switches to a draft of its own, so what
 * was being typed waits under the chat's usual draft and comes back after; the host holds the message meanwhile, so
 * it neither goes out half-changed nor loses its place. The message's files open with it, to remove or add to.
 */
export function useQueuedEdit({
  draftKey,
  queue,
  onPhone,
  drafts,
  setDraft,
  hold,
  save,
  notify,
}: {
  draftKey: string
  /** Null while the chat is not known. */
  queue: QueuedMessage[] | null
  /** Still waiting on this phone, so only changed here. */
  onPhone: (id: string) => boolean
  /** The saved drafts as they are now. */
  drafts: () => Readonly<Record<string, string>>
  setDraft: (key: string, text: string) => void
  hold: (id: string, held: boolean) => void
  /** `attachments` are the message's new files, left out when they did not change. False when the host did not take it. */
  save: (id: string, text: string, attachments?: string[]) => Promise<boolean>
  /** Says why an edit ended by itself. */
  notify: (notice: string) => void
}) {
  const [edit, setEdit] = useState<(OpenedMessage & { kind: 'queued' | 'steer' }) | null>(null)
  // A draft for each message, so opening another while one is open switches the box's text and files together.
  const keyOf = (id: string) => `${draftKey}:queued:${id}`
  const latest = useRef({ edit, hold })
  latest.current = { edit, hold }

  const put = (key: string, box: BoxContent) => {
    setDraft(key, box.text)
    setDraft(`${key}:attachments`, box.files.length ? JSON.stringify(box.files) : '')
  }
  const boxOf = (key: string): BoxContent => {
    const saved = drafts()
    return { text: saved[key] ?? '', files: JSON.parse(saved[`${key}:attachments`] || '[]') as Attachment[] }
  }
  const clear = (id: string) => put(keyOf(id), { text: '', files: [] })
  const close = () => {
    if (edit) clear(edit.id)
    // At once, so a save refused before the next draw does not take this edit for another one.
    latest.current = { edit: null, hold }
    setEdit(null)
  }
  const open = (message: QueuedMessage) => {
    if (edit && edit.id !== message.id) {
      hold(edit.id, false)
      clear(edit.id)
    }
    const files = message.attachments ?? []
    put(keyOf(message.id), { text: visibleMessage(message.text), files })
    setEdit({ id: message.id, raw: message.text, files, kind: message.mode === 'steer' ? 'steer' : 'queued' })
    if (!message.held) hold(message.id, true)
  }
  const cancel = () => {
    if (edit) hold(edit.id, false)
    close()
  }
  /**
   * Saves the box's text and files into the message; with neither changed it is only released. Closing
   * the edit then switches the box back to the chat's own draft.
   */
  const submit = (text: string, attachments: Attachment[] = []) => {
    const next = text.trim()
    if (!edit || (!next && !attachments.length)) return
    const box = { text: next, files: attachments }
    const ids = attachments.map((file) => file.id)
    if (editUnchanged(box, edit.raw, edit.files)) hold(edit.id, false)
    else {
      // Released on another device, or the hold never arrived: the host only changes a held message.
      if (!onPhone(edit.id) && !queue?.find((message) => message.id === edit.id)?.held) hold(edit.id, true)
      void save(
        edit.id,
        replaceVisibleMessage(edit.raw, next),
        sameAttachments(edit.files, ids) ? undefined : ids,
      ).then((taken) => {
        if (!taken) reopen(edit, box)
      })
    }
    close()
  }
  /** A save the host did not take opens again with the person's words; with another open they join the chat's draft. */
  const reopen = (saved: NonNullable<typeof edit>, box: BoxContent) => {
    if (latest.current.edit) return put(draftKey, withUnsaved(boxOf(draftKey), box))
    put(keyOf(saved.id), box)
    setEdit(saved)
  }

  // Sent, removed, or saved on another device while open here: the edit ends, and what was typed is kept.
  const overtaken = edit && queue ? editOvertaken(edit, queue) : null
  const ended = overtaken === 'gone' || (overtaken === 'changed' && !onPhone(edit!.id))
  useEffect(() => {
    if (!ended || !edit || !queue) return
    const { box, notice } = endOvertakenEdit(edit, queue, boxOf(keyOf(edit.id)), boxOf(draftKey))
    put(draftKey, box)
    close()
    if (notice) notify(notice)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the message is overtaken, on the box as it is then
  }, [ended])
  // Leaving the chat mid-edit lets the message go out at its usual moment.
  useEffect(
    () => () => {
      const { edit: open, hold: release } = latest.current
      if (open) release(open.id, false)
    },
    [],
  )

  /** The person removed the open message: its edit goes with it. */
  const drop = (id: string) => {
    if (edit?.id === id) close()
  }

  return {
    edit: edit && { id: edit.id, kind: edit.kind },
    draftKey: edit ? keyOf(edit.id) : draftKey,
    open,
    cancel,
    submit,
    drop,
  }
}
