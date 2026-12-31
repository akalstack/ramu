import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { threadsOnEarlierLogin } from '@ramu/shared/chat/bulkModelChange'
import {
  followChoice,
  limitMoveLabel,
  startLimitLine,
  startMoveLine,
  type LimitChoice,
  type LimitMove,
  type StartLimit,
  type StartMove,
} from '@ramu/shared/chat/startLimit'
import type { AgentSettings, Task, UsageReading } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { BulkModelDialog } from '../../../chat/LazyBulkModelDialog'
import { useHostWriteAccess } from '../../../composer/useHostWriteAccess'
import { t, useLanguage } from '../../../i18n'
import { resumeTime } from '../../../models/limitCopy'
import { LoginMenu, useOtherLogins } from '../../../models/LoginMenu'
import { useMoveItems, useMoveName } from '../../../models/moveItems'
import { windowLabel } from '../../../settings/Usage'
import { useHost } from '../../../workspace/HostProvider'
import { useWorkspace } from '../../../workspace/workspace'

const windowWords = (limit: StartLimit['limit']) => (limit ? windowLabel(limit as UsageReading).toLowerCase() : null)

/** Why a usage limit keeps a thread from starting, in the reader's words. */
export function startLimitWords(limit: StartLimit): string {
  const line = startLimitLine(limit, windowWords(limit.limit), limit.until ? resumeTime(limit.until) : null)
  return t(line.text, line.values)
}

/** Where a limit moved a thread before it began, and why. */
export function startMoveWords(move: StartMove, login: string | null): string {
  const line = startMoveLine(move, windowWords(move.limit), login)
  return t(line.text, line.values)
}

/**
 * One button for each place waiting threads can go: it moves every one of them there, which Ramu does not do by itself
 * (another subscription login, or a model the person chose to wait on). Nothing shows on a device that may only view
 * the host.
 */
export function LimitMoves({
  moves,
  beside,
}: {
  moves: LimitMove[]
  /** Draws what stands with a move's button: the menu of the provider's other logins. */
  beside?: (move: LimitMove, button: ReactNode) => ReactNode
}) {
  useLanguage()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const moveItems = useMoveItems()
  const nameOf = useMoveName()
  const [busy, setBusy] = useState(false)
  if (viewOnly) return null
  return moves.map((move) => {
    const words = limitMoveLabel(move.items.length, nameOf(move))
    const label = t(words.text, words.values)
    const key = `${move.to.provider}:${move.to.model}:${move.to.accountId}:${move.items[0]?.taskId}`
    const button = (
      <Button
        variant="secondary"
        size="xs"
        className="min-w-0 max-w-full"
        disabled={busy}
        onClick={() => {
          if (!canWrite()) return
          setBusy(true)
          void moveItems(move.items, label).finally(() => setBusy(false))
        }}
        data-login-move=""
      >
        <span className="truncate">{label}</span>
      </Button>
    )
    return <Fragment key={key}>{beside ? beside(move, button) : button}</Fragment>
  })
}

/** Threads one login's limit holds, and what that login ran. */
export interface HeldGroup {
  on: LimitChoice
  tasks: Task[]
}

/**
 * The other logins of the provider these threads wait on, in the arrow of `main` or as a button of their own. Picking
 * one moves them all there, each on its own model.
 */
export function HeldLogins({ group: { on, tasks }, main }: { group: HeldGroup; main?: ReactNode }) {
  const { canWrite, viewOnly } = useHostWriteAccess()
  const logins = useOtherLogins(viewOnly ? null : on)
  const moveItems = useMoveItems()
  const [busy, setBusy] = useState(false)
  const models = useModelDialog(tasks)
  if (!logins || viewOnly) return main
  return (
    <>
      <LoginMenu
        logins={logins}
        main={main}
        disabled={busy}
        onPick={(accountId) => {
          if (!canWrite()) return
          setBusy(true)
          const items = tasks.map((task) => ({
            taskId: task.id,
            choice: followChoice((task.startLimit ?? task.heldAt)!.on, { ...on, accountId }),
          }))
          void moveItems(items, t('Switch login')).finally(() => setBusy(false))
        }}
        onOtherModel={models.open}
      />
      {models.dialog}
    </>
  )
}

/** Any other model or login for threads a limit holds: the table that changes several threads at once. */
export function ChooseAnother({ tasks }: { tasks: Task[] }) {
  useLanguage()
  const { viewOnly } = useHostWriteAccess()
  const { open, dialog } = useModelDialog(tasks)
  if (viewOnly || (!tasks.length && !dialog)) return null
  return (
    <>
      <Button variant="ghost" size="xs" onClick={open}>
        {t('Switch model…')}
      </Button>
      {dialog}
    </>
  )
}

function useModelDialog(tasks: Task[]) {
  const { id: hostId } = useHost()
  // The threads it opened on stay, though they stop waiting once moved.
  const [picked, setPicked] = useState<Task[] | null>(null)
  return {
    open: () => setPicked(tasks),
    dialog: picked && (
      <BulkModelDialog
        target={{ kind: 'selection', items: picked.map((task) => ({ hostId, task })) }}
        onClose={() => setPicked(null)}
      />
    ),
  }
}

/**
 * Under the line that says the person changed a chat's login: the button that moves the threads it started before that
 * and that have not begun to the same login.
 */
export function EarlierLoginMove({
  taskId,
  settings,
  at,
}: {
  taskId: string
  settings: AgentSettings
  at: number | undefined
}) {
  const { id: hostId } = useHost()
  const { tasks } = useWorkspace()
  const chat = tasks.find((task) => task.id === taskId)
  const move = useMemo(
    () => (chat ? threadsOnEarlierLogin(chat, { settings, ...(at ? { at } : {}) }, tasks, () => hostId) : null),
    [chat, settings, at, tasks, hostId],
  )
  return move && <LimitMoves moves={[move]} />
}
