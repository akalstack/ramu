import { useState } from 'react'
import {
  FOLLOW_UP_STATE_WORDS,
  followUpSheet,
  followUpThreadState,
  type FollowUpThread,
  type OpenFollowUp,
} from '@ramu/shared/chat/followUps'
import type { ChatFollowUp, FiredFollowUp } from '@ramu/shared/types'
import { Check, Circle, CircleCheck, Clock, Hourglass, Loader2, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { ExpandRow } from '@/components/expand-row'
import { notifyError } from '../chat/Notifications'
import { ComposerTraySection, TRAY_LIST_CLASS, TrayRow } from '../composer/ComposerTraySection'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { Dialog as ConfirmDialog } from '../Menu'

/**
 * What a thread that started threads does once they report: each follow-up still waiting, in the order it will fire, by
 * its short label (a press shows the whole note), with a chip per thread it waits on and where that thread stands, and a
 * quiet cancel that asks first; the ones that fired lately sit in a collapsed Done group at the bottom. A full-width row
 * of the tray rather than a chip: it opens in place, so the transcript makes room for it and covers no message.
 */
export function FollowUpsSection({
  followUps,
  done,
  readOnly,
}: {
  followUps: ChatFollowUp[]
  done: FiredFollowUp[]
  readOnly: boolean
}) {
  useLanguage()
  const ws = useWorkspace()
  const [showDone, setShowDone] = useState(false)
  const title = t('Follow-ups')
  const sheet = followUpSheet(followUps, done, (id) => ws.tasks.find((task) => task.id === id)?.title)
  return (
    <ComposerTraySection aria-label={title} title={title} count={followUps.length} icon={<Hourglass />}>
      <div className="flex max-h-60 flex-col gap-1 overflow-x-hidden overflow-y-auto overscroll-contain">
        {sheet.open.length > 0 && (
          <ol className="m-0 flex list-none flex-col p-0">
            {sheet.open.map((followUp) => (
              <OpenItem key={followUp.id} followUp={followUp} readOnly={readOnly} />
            ))}
          </ol>
        )}
        {sheet.done.length > 0 && (
          <section aria-label={t('Done')} className="flex flex-col gap-0.5">
            <ExpandRow className="px-1.5" expanded={showDone} onToggle={() => setShowDone((open) => !open)}>
              {t('Done ({0})', { 0: sheet.done.length })}
            </ExpandRow>
            {showDone && (
              <ol className={TRAY_LIST_CLASS}>
                {sheet.done.map((followUp) => (
                  <TrayRow
                    key={followUp.id}
                    lead={<CircleCheck size={14} className="text-(--good)" />}
                    title={followUp.label}
                  />
                ))}
              </ol>
            )}
          </section>
        )}
      </div>
    </ComposerTraySection>
  )
}

function OpenItem({ followUp, readOnly }: { followUp: OpenFollowUp; readOnly: boolean }) {
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [showNote, setShowNote] = useState(false)
  const cancel = () => {
    setConfirming(false)
    setBusy(true)
    void invoke('threads.cancelFollowUp', followUp.id)
      .catch((error: unknown) => notifyError(errorText(error), t('Cancel follow-up')))
      .finally(() => setBusy(false))
  }
  return (
    <li className="group/follow-up flex min-w-0 items-start gap-2 rounded-(--radius-s) py-0.5 pr-1.5 pl-2">
      <Circle aria-hidden size={14} className="mt-[5px] flex-none text-muted-foreground" />
      <div className="min-w-0 flex-1">
        {/* The threads follow the label on its line and wrap under it when they need the width. */}
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <Button
            variant="ghost"
            size="xs"
            className="-ml-1.5 h-auto min-h-6 max-w-full justify-start px-1.5 text-left font-medium whitespace-normal"
            aria-expanded={showNote}
            title={showNote ? t('Hide note') : t('Show note')}
            onClick={() => setShowNote((shown) => !shown)}
          >
            {followUp.label}
          </Button>
          <ul aria-label={t('Waits on')} className="m-0 flex max-w-full min-w-0 list-none flex-wrap gap-1 p-0">
            {followUp.threads.map((thread) => (
              <li key={thread.id} className="max-w-full min-w-0">
                <ThreadChip thread={thread} />
              </li>
            ))}
          </ul>
        </div>
        {showNote && (
          <p className="m-0 py-1 text-caption break-words whitespace-pre-wrap text-muted-foreground">{followUp.note}</p>
        )}
      </div>
      {!readOnly && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="flex-none text-muted-foreground opacity-0 group-focus-within/follow-up:opacity-100 group-hover/follow-up:opacity-100 [@media(hover:none)]:opacity-100"
          disabled={busy}
          aria-label={t('Cancel follow-up')}
          title={t('Cancel follow-up')}
          onClick={() => setConfirming(true)}
        >
          <X size={12} />
        </Button>
      )}
      {confirming && (
        <ConfirmDialog
          title={t('Cancel “{0}”?', { 0: followUp.label })}
          confirmLabel={t('Cancel follow-up')}
          danger
          onCancel={() => setConfirming(false)}
          onConfirm={cancel}
        >
          <p className="m-0 text-caption text-muted-foreground">
            {t('The thread won’t be woken when these threads report. Their reports still arrive.')}
          </p>
        </ConfirmDialog>
      )}
    </li>
  )
}

/** One thread a follow-up waits on, as a capsule that opens it: its name, then a glyph and word for where it stands. */
function ThreadChip({ thread }: { thread: FollowUpThread }) {
  const ws = useWorkspace()
  const task = ws.tasks.find((entry) => entry.id === thread.id)
  const name = task?.title || t('a thread')
  const state = followUpThreadState(thread, task)
  const words = t(FOLLOW_UP_STATE_WORDS[state])
  return (
    <Button
      variant="secondary"
      size="xs"
      className="max-w-full"
      aria-label={`${name}: ${words}`}
      title={`${name} · ${words}`}
      onClick={() => ws.openTask(thread.id)}
    >
      {state === 'reported' ? (
        <Check aria-hidden className="size-3 flex-none text-(--good)" />
      ) : state === 'working' ? (
        <Loader2
          aria-hidden
          className="size-3 flex-none animate-spin text-muted-foreground motion-reduce:animate-none"
        />
      ) : (
        <Clock aria-hidden className="size-3 flex-none text-muted-foreground" />
      )}
      <span className="truncate">{name}</span>
      <span className="flex-none font-normal text-muted-foreground">· {words}</span>
    </Button>
  )
}
