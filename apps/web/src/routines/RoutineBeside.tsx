import { useState } from 'react'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { DETAIL_COLUMN_CLASS } from '@/components/page-header'
import { QuietNote } from '@/components/quiet-note'
import { CalendarClock, X } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { UnpinGone } from '../workspace/pinned'
import { RoutineDetail, RoutineEditor, useRoutines } from './RoutinesPage'

/** One routine in a conversation's panel: its schedule, actions and runs, and its editor, as on the Routines page. */
export function RoutineBeside({ id, onClose }: { id: string; onClose: () => void }) {
  useLanguage()
  const host = useHost()
  const { select } = useHostSelection()
  const viewOnly = useViewOnly()
  const { routines, runs, failover, reload, loading, error } = useRoutines()
  const [editing, setEditing] = useState(false)
  const [templates, setTemplates] = useState(false)
  const [busy, setBusy] = useState(false)
  const routine = routines.find((entry) => entry.id === id)
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await work()
      await reload()
    } catch (reason) {
      notifyError(errorText(reason), t('Routines'))
    } finally {
      setBusy(false)
    }
  }
  return (
    // The Routines page's letter keys don't work here, where they would act while the person reads the conversation.
    <div
      className={`${DETAIL_COLUMN_CLASS} gap-3 [&_.routine-card_kbd]:hidden`}
      onKeyDown={(event) => {
        // Esc leaves the editor before it closes the routine.
        if (event.key !== 'Escape' || !editing || event.defaultPrevented) return
        if ((event.target as HTMLElement).closest('input, textarea, [contenteditable="true"], [role="menu"]')) return
        event.stopPropagation()
        setEditing(false)
      }}
    >
      {/* In a narrow panel the way back to the list stands above it instead. */}
      <Button
        variant="ghost"
        size="icon-sm"
        className="hidden self-end text-muted-foreground in-data-[list-place=both]:inline-flex"
        aria-label={t('Close')}
        title={t('Close')}
        onClick={onClose}
      >
        <X size={16} />
      </Button>
      {!routine ? (
        loading ? (
          <LoadingLine label={t('Loading…')} />
        ) : error ? (
          <>
            <QuietNote icon={CalendarClock}>
              {t('This routine could not be read.')} {error}
            </QuietNote>
            <Button variant="secondary" size="sm" className="self-center" onClick={() => void reload().catch(() => {})}>
              {t('Try again')}
            </Button>
          </>
        ) : (
          <QuietNote icon={CalendarClock} action={<UnpinGone />}>
            {t('This routine no longer exists.')}
          </QuietNote>
        )
      ) : editing ? (
        <RoutineEditor
          key={routine.id}
          routine={routine}
          templatesOpen={templates}
          onTemplatesOpen={setTemplates}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            void reload().catch(() => {})
          }}
        />
      ) : (
        <RoutineDetail
          key={routine.id}
          routine={routine}
          runs={runs.filter((run) => run.routineId === routine.id)}
          failover={failover}
          offline={false}
          away={false}
          hostName=""
          busy={busy || viewOnly}
          onAct={act}
          onRunNow={() => void act(() => host.invoke('routines.runNow', routine.id))}
          onEdit={() => setEditing(true)}
          onOpenRun={(run) => {
            if (run.taskId)
              select(host.id, {
                kind: 'task',
                taskId: run.taskId,
                ...(run.sessionId ? { sessionId: run.sessionId } : {}),
              })
          }}
        />
      )}
    </div>
  )
}
