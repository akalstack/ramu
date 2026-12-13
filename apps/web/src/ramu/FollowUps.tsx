import { useState } from 'react'
import { followUpSheet, type FollowUpThread, type OpenFollowUp } from '@ramu/shared/chat/followUps'
import type { ChatFollowUp, FiredFollowUp } from '@ramu/shared/types'
import { Check, Circle, CircleCheck, Hourglass, Loader2, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { ExpandRow } from '@/components/expand-row'
import { notifyError } from '../chat/Notifications'
import { ComposerTraySection, TRAY_LIST_CLASS, TrayRow } from '../composer/ComposerTraySection'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'

/**
 * What a thread that started threads does once they report: each follow-up still waiting by its short label, with a
 * chip per thread it waits on (a check once that thread reported, a spinner while it works) and Cancel; the ones that
 * fired lately sit in a collapsed Done group at the bottom. A quiet chip in the tray, counting the ones still waiting.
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
  const [showDone, setShowDone] = useState(false)
  const title = t('Follow-ups')
  const sheet = followUpSheet(followUps, done)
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
              {t('Done')} · {sheet.done.length}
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
                disabled={busy}
                aria-label={t('Cancel follow-up')}
                title={t('Cancel follow-up')}
                onClick={() => {
                  setBusy(true)
                  void invoke('threads.cancelFollowUp', followUp.id)
                    .catch((error: unknown) => notifyError(errorText(error), t('Cancel follow-up')))
                    .finally(() => setBusy(false))
                }}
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
    </li>
  )
}

/** One thread a follow-up waits on, as a capsule that opens it: a check once it reported, a spinner while it works. */
function ThreadChip({ thread }: { thread: FollowUpThread }) {
  const ws = useWorkspace()
  const name = ws.tasks.find((task) => task.id === thread.id)?.title || t('a thread')
  const state = thread.reported ? t('Reported') : t('Working')
  return (
    <Button
      variant="secondary"
      size="xs"
      className="max-w-56"
      aria-label={`${name}: ${state}`}
      title={`${name} · ${state}`}
      onClick={() => ws.openTask(thread.id)}
    >
      {thread.reported ? (
        <Check aria-hidden className="size-3 flex-none text-(--good)" />
      ) : (
        <Loader2
          aria-hidden
          className="size-3 flex-none animate-spin text-muted-foreground motion-reduce:animate-none"
        />
      )}
      <span className="truncate">{name}</span>
    </Button>
  )
}
