import { useCallback, useEffect, useRef, useState } from 'react'
import type { Attachment } from '@ramu/shared/types'
import {
  editOvertaken,
  editUnchanged,
  endOvertakenEdit,
  withUnsaved,
  type BoxContent,
  type WaitingMessage,
} from '@ramu/shared/chat/queuedEdit'
import { replaceVisibleMessage, sameAttachments } from '@ramu/shared/chat/visibleMessage'
import { isUploading } from '@ramu/shared/outbox'
import { uploadsSettled } from '../../../composer/uploads'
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
  notify,
  focus,
}: {
  sessionId: string
  /** Every message that may be open for editing; one that leaves this list ends its edit. Null until it is known. */
  queued: readonly WaitingMessage[] | null
  local?: Partial<Record<LocalKind, LocalEdits>>
  /** Read when an edit starts or is saved, so the hook's owner need not redraw as the person types. */
  draft: () => string
  setDraft: (text: string) => void
  attachments: Attachment[]
  setAttachments: (files: Attachment[]) => void
  act: Act
  /** Says why an edit ended by itself. */
  notify: (notice: string) => void
  focus: (caret: number) => void
}) {
  const { invoke } = useHost()
  const [edit, setEdit] = useState<(QueuedEdit & { raw: string; files: Attachment[]; aside: BoxContent }) | null>(null)
  const latest = useRef(edit)
  latest.current = edit
  const latestFiles = useRef(attachments)
  latestFiles.current = attachments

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
    else if (!message.held)
      void act(async () => {
        try {
          await invoke('agent.holdQueued', sessionId, message.id, true)
        } catch (error) {
          // An edit that ended meanwhile has said why itself.
          if (latest.current?.id === message.id) throw error
        }
      })
    requestAnimationFrame(() => focus(text.length))
  }

  const close = (aside: BoxContent) => {
    // At once, so a save refused before the next draw does not take this edit for another one.
    latest.current = null
    latestFiles.current = aside.files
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

  /** A save the host did not take opens again with the person's words; under another edit they wait for its end. */
  const reopen = (saved: NonNullable<typeof edit>, box: BoxContent) => {
    const open = latest.current
    if (open) return setEdit({ ...open, aside: withUnsaved(open.aside, box) })
    setEdit({ ...saved, aside: { text: draft(), files: latestFiles.current } })
    setDraft(box.text)
    setAttachments(box.files)
  }

  /** Saves the box's text and files into the message; false when there was nothing being edited, so the caller sends as usual. */
  const save = (files: Attachment[] = attachments): boolean => {
    const current = latest.current
    if (!current) return false
    const next = draft().trim()
    if (!next && !files.length) return true
    const sameFiles = sameAttachments(
      current.files,
      files.map((file) => file.id),
    )
    close(current.aside)
    const mine = localOf(local, current.kind)
    const box = { text: next, files }
    const held = queued?.find((message) => message.id === current.id)?.held
    if (editUnchanged(box, current.raw, current.files)) release(current)
    else if (mine && (current.kind === 'unsent' || !files.some(isUploading)))
      mine.save(current.id, replaceVisibleMessage(current.raw, next), files)
    else
      void act(async () => {
        try {
          // The message stays held, as it was, until its new files are there: it is changed in one step.
          const ready = await uploadsSettled(files)
          if (mine) return mine.save(current.id, replaceVisibleMessage(current.raw, next), ready)
          // Released on another device, or the hold never arrived: the host only changes a held message.
          if (!held) await invoke('agent.holdQueued', sessionId, current.id, true)
          await invoke(
            'agent.editQueued',
            sessionId,
            current.id,
            replaceVisibleMessage(current.raw, next),
            // Left out when unchanged, so the host keeps the files it already holds.
            ...(sameFiles ? [] : ([ready.map((file) => file.id)] as const)),
          )
        } catch (error) {
          reopen(current, box)
          throw error
        }
      })
    return true
  }

  // Sent, removed, or saved on another device while open here: the edit ends, and what was typed is kept. One still on
  // this device is only ever changed here.
  const overtaken = edit && queued ? editOvertaken(edit, queued) : null
  const ended = overtaken === 'gone' || (overtaken === 'changed' && !localOf(local, edit!.kind))
  useEffect(() => {
    const current = latest.current
    if (!ended || !current || !queued) return
    const { box, notice } = endOvertakenEdit(current, queued, { text: draft(), files: attachments }, current.aside)
    close(box)
    if (notice) notify(notice)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the message is overtaken, on the box as it is then
  }, [ended])

  // Leaving the chat mid-edit lets the message go out at its usual moment.
  useEffect(() => () => void (latest.current && release(latest.current)), [release])

  /** The person removed the open message: its edit goes with it. */
  const drop = (id: string) => {
    if (latest.current?.id === id) close(latest.current.aside)
  }

  return { edit: edit && { id: edit.id, kind: edit.kind }, start, cancel: finish, save, drop }
}
