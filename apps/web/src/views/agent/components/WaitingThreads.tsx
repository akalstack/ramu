import { useState } from 'react'
import { waitingThreads } from '@ramu/shared/chat/bulkModelChange'
import { heldGroups, heldKey, limitMoves, waitingThreadsLine } from '@ramu/shared/chat/startLimit'
import { noFallbackText } from '@ramu/shared/providers/fallbackRows'
import type { AgentSettings } from '@ramu/shared/types'
import { Clock3 } from '@/icons'
import { t, useLanguage } from '../../../i18n'
import { resumeTime } from '../../../models/limitCopy'
import { Along, SetUpFallback } from '../../../models/LimitMove'
import { useHost } from '../../../workspace/HostProvider'
import { useWorkspace, useWorkspaceSelect } from '../../../workspace/workspace'
import { ChooseAnother, HeldLogins, LimitMoves } from './LimitMoves'

type HeldOn = Pick<AgentSettings, 'provider' | 'accountId'>

/** Whether threads the chat started wait at a limit; `movedWith` is what the chat itself is held on, if it is. */
export function useHasWaitingThreads(host: string, taskId: string, movedWith?: HeldOn): boolean {
  return useWorkspaceSelect(host, (store) => {
    const chat = taskId ? store?.task(taskId) : undefined
    return !!store && !!chat && !!waitingThreads(chat, store.tasks, () => host, undefined, movedWith)
  })
}

/**
 * One line above the message box for every thread of the chat that waits at a limit, with where one press takes them.
 * Their rows and cards say only their own state.
 */
export function WaitingThreadsRow({
  taskId,
  movedWith,
  readOnly,
}: {
  taskId: string
  movedWith?: HeldOn
  readOnly: boolean
}) {
  useLanguage()
  // A thread with work done hands its conversation over, so it goes along only when ticked or when it is all there is.
  const [takesBegun, setTakesBegun] = useState(false)
  const { id: hostId } = useHost()
  const { tasks } = useWorkspace()
  const chat = tasks.find((task) => task.id === taskId)
  const waiting = chat && waitingThreads(chat, tasks, () => hostId, undefined, movedWith)
  if (!waiting) return null
  const { unbegun, begun, until, noFallback } = waiting
  const line = waitingThreadsLine(until.length, until, resumeTime)
  const mixed = unbegun.length > 0 && begun.length > 0
  const going = [...unbegun, ...(takesBegun || !unbegun.length ? begun : [])]
  const limitOf = (task: (typeof going)[number]) => task.startLimit ?? task.heldAt
  const groups = heldGroups(going, limitOf)
  const moves = limitMoves(going, going, (task) => task.id, limitOf)
  return (
    <div data-waiting-threads="">
      <div role="status" className="flex items-center gap-2 min-h-7 px-1 text-caption">
        <Clock3 size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-muted-foreground">
          {t(line.text, line.values)}
          {noFallback ? `. ${t(noFallbackText(noFallback))}` : ''}
        </span>
      </div>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 py-1 text-caption">
          <LimitMoves
            moves={moves}
            beside={(move, button) => <HeldLogins group={groups.get(heldKey(move.on))!} main={button} />}
          />
          {[...groups]
            .filter(([key]) => !moves.some((move) => heldKey(move.on) === key))
            .map(([key, group]) => (
              <HeldLogins key={key} group={group} />
            ))}
          <ChooseAnother tasks={going} />
          {noFallback && <SetUpFallback />}
          {mixed && (
            <Along checked={takesBegun} disabled={false} onChange={setTakesBegun}>
              {begun.length > 1
                ? t('Also move {0} threads with work done', { 0: begun.length })
                : t('Also move 1 thread with work done')}
            </Along>
          )}
        </div>
      )}
    </div>
  )
}
