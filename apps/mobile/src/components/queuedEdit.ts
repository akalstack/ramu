import { useEffect, useRef, useState } from 'react'
import type { Attachment, QueuedMessage } from '@ramu/shared/types'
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
  setDraft,
  hold,
  save,
}: {
  draftKey: string
  queue: QueuedMessage[]
  setDraft: (key: string, text: string) => void
  hold: (id: string, held: boolean) => void
  /** `attachments` are the message's new files, left out when they did not change. */
  save: (id: string, text: string, attachments?: string[]) => void
}) {
  const [edit, setEdit] = useState<{
    id: string
    raw: string
    files: Attachment[]
    kind: 'queued' | 'steer'
  } | null>(null)
  // A draft for each message, so opening another while one is open switches the box's text and files together.
  const keyOf = (id: string) => `${draftKey}:queued:${id}`
  const latest = useRef({ edit, hold })
  latest.current = { edit, hold }

  const clear = (id: string) => {
    setDraft(keyOf(id), '')
    setDraft(`${keyOf(id)}:attachments`, '')
  }
  const close = () => {
    if (edit) clear(edit.id)
    setEdit(null)
  }
  const open = (message: QueuedMessage) => {
    if (edit && edit.id !== message.id) {
      hold(edit.id, false)
      clear(edit.id)
    }
    const files = message.attachments ?? []
    setDraft(keyOf(message.id), visibleMessage(message.text))
    setDraft(`${keyOf(message.id)}:attachments`, JSON.stringify(files))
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
  const submit = (text: string, attachments: string[] = []) => {
    const next = text.trim()
    if (!edit || (!next && !attachments.length)) return
    const sameFiles = sameAttachments(edit.files, attachments)
    if (sameFiles && next === visibleMessage(edit.raw).trim()) hold(edit.id, false)
    else save(edit.id, replaceVisibleMessage(edit.raw, next), sameFiles ? undefined : attachments)
    close()
  }

  // A message that left the queue while open (sent, or removed on another device) ends the edit.
  const gone = !!edit && !queue.some((message) => message.id === edit.id)
  useEffect(() => {
    if (gone) close()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the message leaves; `close` only writes state
  }, [gone])
  // Leaving the chat mid-edit lets the message go out at its usual moment.
  useEffect(
    () => () => {
      const { edit: open, hold: release } = latest.current
      if (open) release(open.id, false)
    },
    [],
  )

  return {
    edit: edit && { id: edit.id, kind: edit.kind },
    draftKey: edit ? keyOf(edit.id) : draftKey,
    open,
    cancel,
    submit,
  }
}
