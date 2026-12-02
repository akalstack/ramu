import { useCallback, useEffect, useRef, useState } from 'react'
import type { Attachment, QueuedMessage } from '@ramu/shared/types'
import { replaceVisibleMessage, sameAttachments } from '@ramu/shared/chat/visibleMessage'
import { visibleText } from '../lib/messages'
import { useHost } from '../../../workspace/HostProvider'

type Act = (fn: () => Promise<unknown>) => Promise<void>

export interface QueuedEdit {
  id: string
  kind: 'queued' | 'steer'
}

/**
 * Editing a queued message or a waiting steer in the message box. The message is held on the host while it is edited,
 * so it neither goes out half-changed nor loses its place. Its files open in the box with it, to remove or add to; what
 * was being typed and attached is put aside and comes back after.
 */
export function useQueuedEdit({
  sessionId,
  queued,
  draft,
  setDraft,
  attachments,
  setAttachments,
  act,
  focus,
}: {
  sessionId: string
  queued: QueuedMessage[]
  /** Read when an edit starts or is saved, so the hook's owner need not redraw as the person types. */
  draft: () => string
  setDraft: (text: string) => void
  attachments: Attachment[]
  setAttachments: (files: Attachment[]) => void
  act: Act
  focus: (caret: number) => void
}) {
  const { invoke } = useHost()
  const [edit, setEdit] = useState<
    (QueuedEdit & { raw: string; files: Attachment[]; aside: { text: string; files: Attachment[] } }) | null
  >(null)
  const latest = useRef(edit)
  latest.current = edit

  const release = useCallback(
    (id: string) => void invoke('agent.holdQueued', sessionId, id, false).catch(() => {}),
    [invoke, sessionId],
  )

  const start = (message: QueuedMessage, kind: QueuedEdit['kind']) => {
    if (latest.current) release(latest.current.id)
    const text = visibleText(message.text)
    const files = message.attachments ?? []
    const aside = latest.current?.aside ?? { text: draft(), files: attachments }
    setEdit({ id: message.id, kind, raw: message.text, files, aside })
    setDraft(text)
    setAttachments(files)
    if (!message.held) void act(() => invoke('agent.holdQueued', sessionId, message.id, true))
    requestAnimationFrame(() => focus(text.length))
  }

  const close = (aside: { text: string; files: Attachment[] }) => {
    setEdit(null)
    setDraft(aside.text)
    setAttachments(aside.files)
  }

  const finish = () => {
    const current = latest.current
    if (!current) return
    close(current.aside)
    release(current.id)
  }

  /** Saves the box's text and files into the message; false when there was nothing being edited, so the caller sends as usual. */
  const save = (): boolean => {
    const current = latest.current
    if (!current) return false
    const next = draft().trim()
    if (!next && !attachments.length) return true
    const ids = attachments.map((file) => file.id)
    const sameFiles = sameAttachments(current.files, ids)
    close(current.aside)
    if (sameFiles && next === visibleText(current.raw).trim()) release(current.id)
    else
      void act(() =>
        invoke(
          'agent.editQueued',
          sessionId,
          current.id,
          replaceVisibleMessage(current.raw, next),
          // Left out when unchanged, as an older host takes only the text.
          ...(sameFiles ? [] : ([ids] as const)),
        ),
      )
    return true
  }

  // A message that left the queue while being edited (removed on another device, or sent) ends the edit.
  const gone = !!edit && !queued.some((message) => message.id === edit.id)
  useEffect(() => {
    if (!gone) return
    const current = latest.current
    if (!current) return
    setEdit(null)
    setDraft(current.aside.text)
    setAttachments(current.aside.files)
  }, [gone, setDraft, setAttachments])

  // Leaving the chat mid-edit lets the message go out at its usual moment.
  useEffect(() => () => void (latest.current && release(latest.current.id)), [release])

  return { edit: edit && { id: edit.id, kind: edit.kind }, start, cancel: finish, save }
}
