import { useCallback, useEffect, useRef, useState } from 'react'
import type { Attachment } from '@ramu/shared/types'
import { replaceVisibleMessage, sameAttachments } from '@ramu/shared/chat/visibleMessage'
import { visibleText } from '../lib/messages'
import { useHost } from '../../../workspace/HostProvider'

type Act = (fn: () => Promise<unknown>) => Promise<void>

export interface QueuedEdit {
  id: string
  /** Held on the host (`queued`, `steer`), or on this device until it reaches the host (`outbox`, `unsent`). */
  kind: 'queued' | 'steer' | LocalKind
}

type LocalKind = 'outbox' | 'unsent'

/** A message this device keeps until the host has it: it is held and changed here rather than on the host. */
export interface LocalEdits {
  hold: (id: string, held: boolean) => void
  save: (id: string, text: string, files: Attachment[]) => void
}

const localOf = (local: Partial<Record<LocalKind, LocalEdits>> | undefined, kind: QueuedEdit['kind']) =>
  kind === 'outbox' || kind === 'unsent' ? local?.[kind] : undefined

/** What an edit opens: the message as sent, with Ramu's own blocks kept around what the person wrote. */
export interface EditableMessage {
  id: string
  text: string
  attachments?: Attachment[]
  held?: boolean
}

/**
 * Editing a waiting message in the message box: a queued message or waiting steer on the host, or one this device
 * keeps until the host has it. The message is held while it is edited, so it neither goes out half-changed nor loses
 * its place, and saving changes it where it is. Its files open in the box with it, to remove or add to; what was being
 * typed and attached is put aside and comes back after.
 */
export function useQueuedEdit({
  sessionId,
  queued,
  local,
  draft,
  setDraft,
  attachments,
  setAttachments,
  act,
  focus,
}: {
  sessionId: string
  /** Every message that may be open for editing; one that leaves this list ends its edit. */
  queued: readonly { id: string }[]
  local?: Partial<Record<LocalKind, LocalEdits>>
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

  const localRef = useRef(local)
  localRef.current = local
  const release = useCallback(
    ({ id, kind }: QueuedEdit) => {
      const mine = localOf(localRef.current, kind)
      if (mine) mine.hold(id, false)
      else void invoke('agent.holdQueued', sessionId, id, false).catch(() => {})
    },
    [invoke, sessionId],
  )

  const start = (message: EditableMessage, kind: QueuedEdit['kind']) => {
    if (latest.current) release(latest.current)
    const text = visibleText(message.text)
    const files = message.attachments ?? []
    const aside = latest.current?.aside ?? { text: draft(), files: attachments }
    setEdit({ id: message.id, kind, raw: message.text, files, aside })
    setDraft(text)
    setAttachments(files)
    const mine = localOf(local, kind)
    if (mine) mine.hold(message.id, true)
    else if (!message.held) void act(() => invoke('agent.holdQueued', sessionId, message.id, true))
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
    release(current)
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
    const mine = localOf(local, current.kind)
    if (sameFiles && next === visibleText(current.raw).trim()) release(current)
    else if (mine) mine.save(current.id, replaceVisibleMessage(current.raw, next), attachments)
    else
      void act(() =>
        invoke(
          'agent.editQueued',
          sessionId,
          current.id,
          replaceVisibleMessage(current.raw, next),
          // Left out when unchanged, so the host keeps the files it already holds.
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
  useEffect(() => () => void (latest.current && release(latest.current)), [release])

  return { edit: edit && { id: edit.id, kind: edit.kind }, start, cancel: finish, save }
}
