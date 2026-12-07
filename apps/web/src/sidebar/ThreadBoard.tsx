import { useState } from 'react'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Globe, Hand } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { openThread } from '../navigation/openThread'
import { openBrowser } from '../views/browserPane'
import { useHost } from '../workspace/HostProvider'
import { HostScope, useWorkspace } from '../workspace/workspace'
import type { HostThreads } from '../work/hostThreads'
import { TaskRow } from './projects/TaskRow'
import { threadProjectName } from './projects/threadLists'

/**
 * A thread on the board: its usual row, and while it works what it does right now, with **Browser** to watch its
 * browser and **Take over**, which stops its turn and hands the person the message box. Acts through its own host.
 */
export function BoardRow({ task, source, hideAgents }: { task: Task; source: HostThreads; hideAgents: boolean }) {
  return (
    <HostScope host={source.host} store={source.store}>
      <div className="flex flex-col">
        <TaskRow task={task} projectName={threadProjectName(source.projects, task.projectId)} hideAgents={hideAgents} />
        {task.status === 'running' && <LiveWork task={task} />}
      </div>
    </HostScope>
  )
}

function LiveWork({ task }: { task: Task }) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host, invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const step = task.step
  const doing = step ? [t(step.label), step.detail].filter(Boolean).join(' ') : t('Working')
  const takeOver = () => {
    setBusy(true)
    void invoke('threads.takeOver', task.id)
      .then(() => {
        openThread(ws, host, task.id)
        requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-composer-input]')?.focus())
      })
      .catch((error: unknown) => notifyError(errorText(error), t('Take over')))
      .finally(() => setBusy(false))
  }
  return (
    <div className="ml-7 flex min-h-6 min-w-0 items-center gap-1 pr-1 text-caption text-muted-foreground">
      <span className="min-w-0 flex-1 truncate" title={doing} aria-live="polite">
        {doing}
      </span>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={t('Watch its browser')}
        title={t('Watch its browser')}
        onClick={() => {
          openThread(ws, host, task.id)
          openBrowser(ws, task.id)
        }}
      >
        <Globe size={12} />
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        disabled={busy}
        aria-label={t('Take over')}
        title={t('Stops its turn so you write the next message')}
        onClick={takeOver}
      >
        <Hand size={12} />
      </Button>
    </div>
  )
}
