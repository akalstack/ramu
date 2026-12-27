import { useState } from 'react'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { QuietNote } from '@/components/quiet-note'
import { CalendarClock, ChevronLeft } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { RoutineDetail, RoutineEditor, useRoutines } from './RoutinesPage'

/** One routine in a conversation's panel: its schedule, actions and runs, and its editor, as on the Routines page. */
export function RoutineBeside({ id, onBack }: { id: string; onBack: () => void }) {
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
    <div className="flex min-w-0 flex-col gap-3 px-2 pt-1 [&_.routine-card_kbd]:hidden">
      <Button variant="ghost" size="sm" className="self-start" onClick={onBack}>
        <ChevronLeft size={14} /> {t('Routines')}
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
          <QuietNote icon={CalendarClock}>{t('This routine no longer exists.')}</QuietNote>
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
