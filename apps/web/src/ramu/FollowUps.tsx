import { useState } from 'react'
import { followUpSheet, followUpThreadState, type FollowUpThread, type OpenFollowUp } from '@ramu/shared/chat/followUps'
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
 * its short label, with a chip per thread it waits on (a spinner while it works, a clock while it waits its turn, a check
 * once it reported) and a quiet cancel that asks first; the ones that fired lately sit in a collapsed Done group at the
 * bottom. A quiet chip in the tray, counting the ones still waiting.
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
          <ol className="m-0 flex list-none flex-col gap-1 p-0">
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
  const cancel = () => {
    setConfirming(false)
    setBusy(true)
    void invoke('threads.cancelFollowUp', followUp.id)
      .catch((error: unknown) => notifyError(errorText(error), t('Cancel follow-up')))
      .finally(() => setBusy(false))
  }
  return (
    <li className="flex flex-col gap-1 pb-1">
      <ol className="m-0 list-none p-0">
        <TrayRow
          lead={<Circle size={14} />}
          title={followUp.label}
          tooltip={followUp.note}
          actions={
            !readOnly && (
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground"
                disabled={busy}
                aria-label={t('Cancel follow-up')}
                title={t('Cancel follow-up')}
                onClick={() => setConfirming(true)}
              >
                <X size={12} />
              </Button>
            )
          }
        />
      </ol>
      <ul aria-label={t('Waits on')} className="m-0 flex list-none flex-wrap gap-1 p-0 pl-8">
        {followUp.threads.map((thread) => (
          <li key={thread.id} className="min-w-0">
            <ThreadChip thread={thread} />
          </li>
        ))}
      </ul>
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

/** One thread a follow-up waits on, as a capsule that opens it: a spinner at work, a clock waiting its turn, a check reported. */
function ThreadChip({ thread }: { thread: FollowUpThread }) {
  const ws = useWorkspace()
  const task = ws.tasks.find((entry) => entry.id === thread.id)
  const name = task?.title || t('a thread')
  const state = followUpThreadState(thread, task)
  const words = t(state === 'reported' ? 'Reported' : state === 'working' ? 'Working' : 'Waiting')
  return (
    <Button
      variant="secondary"
      size="xs"
      className="max-w-56"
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
    </Button>
  )
}
