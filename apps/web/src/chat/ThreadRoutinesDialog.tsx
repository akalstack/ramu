import { useEffect, useState } from 'react'
import {
  askToArchive,
  offerResume,
  reopensLine,
  type Archiving,
  type ArchivingThread,
  type RoutineQuestion,
} from '@ramu/shared/chat/threadRoutines'
import { Dialog } from '../Menu'
import { currentLanguage, t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { notifyError } from './Notifications'

type Request = { question: RoutineQuestion; resolve: (agreed: boolean) => void }
let active: Request | null = null
let listener: ((request: Request | null) => void) | null = null

function ask(question: RoutineQuestion): Promise<boolean> {
  // Nothing pauses, ends or resumes without the person's word.
  if (!listener) return Promise.resolve(false)
  active?.resolve(false)
  return new Promise((resolve) => {
    active = { question, resolve }
    listener!(active)
  })
}

/**
 * Asks before archiving threads whose routines or waits that would stop, once for all of them. Resolves with how to
 * archive each and take it back, or null when the person keeps the threads.
 */
export const confirmArchive = (threads: ArchivingThread[]): Promise<Archiving | null> => askToArchive(threads, ask, t)

/** Once threads are back from the archive, offers to resume the routines archiving them paused. */
export const offerRoutines = (threads: ArchivingThread[]): void =>
  void offerResume(threads, ask, t).catch((error: unknown) => notifyError(errorText(error), t('Resume routines?')))

/** "Reopens Monday 09:00 for …", for threads just marked done; empty when no routine opens them again. */
export const reopens = (threads: ArchivingThread[]): Promise<string> => reopensLine(threads, t, currentLanguage())

export function ThreadRoutinesDialog() {
  useLanguage()
  const [request, setRequest] = useState<Request | null>(null)
  useEffect(() => {
    listener = setRequest
    return () => {
      listener = null
      active?.resolve(false)
      active = null
    }
  }, [])
  const finish = (agreed: boolean) => {
    // Resolve before clearing: the React Compiler folds a `const current = active` alias into a read after `active = null`.
    active?.resolve(agreed)
    active = null
    setRequest(null)
  }
  if (!request) return null
  const { title, lines, confirm, cancel } = request.question
  return (
    <Dialog
      title={title}
      confirmLabel={confirm}
      cancelLabel={cancel}
      onConfirm={() => finish(true)}
      onCancel={() => finish(false)}
    >
      {lines.map((line) => (
        <p key={line} className="break-words">
          {line}
        </p>
      ))}
    </Dialog>
  )
}
