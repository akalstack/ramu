import { useMemo, useState } from 'react'
import { threadsOnEarlierLogin } from '@ramu/shared/chat/bulkModelChange'
import {
  limitMoveLabel,
  startLimitLine,
  startMoveLine,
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
export function LimitMoves({ moves }: { moves: LimitMove[] }) {
  useLanguage()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const moveItems = useMoveItems()
  const nameOf = useMoveName()
  const [busy, setBusy] = useState(false)
  if (viewOnly) return null
  return moves.map((move) => {
    const words = limitMoveLabel(move.items.length, nameOf(move))
    const label = t(words.text, words.values)
    return (
      <Button
        key={`${move.to.provider}:${move.to.model}:${move.to.accountId}:${move.items[0]?.taskId}`}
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
  })
}

/** Any other model or login for threads a limit holds: the table that changes several threads at once. */
export function ChooseAnother({ tasks }: { tasks: Task[] }) {
  useLanguage()
  const { id: hostId } = useHost()
  const { viewOnly } = useHostWriteAccess()
  const [picked, setPicked] = useState<Task[] | null>(null)
  if (viewOnly || (!tasks.length && !picked)) return null
  return (
    <>
      <Button variant="ghost" size="xs" onClick={() => setPicked(tasks)}>
        {t('Choose another…')}
      </Button>
      {/* The threads it opened on stay, though they stop waiting once moved. */}
      {picked && (
        <BulkModelDialog
          target={{ kind: 'selection', items: picked.map((task) => ({ hostId, task })) }}
          onClose={() => setPicked(null)}
        />
      )}
    </>
  )
}

/** Opens the fallback order in Settings, for a thread no row of it can ever take over. */
export function ChooseFallback() {
  useLanguage()
  return (
    <Button
      variant="secondary"
      size="xs"
      onClick={() =>
        window.dispatchEvent(
          new CustomEvent('ramu:settings', { detail: { section: 'models', target: 'Provider fallback' } }),
        )
      }
    >
      {t('Choose a fallback model')}
    </Button>
  )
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
