import { useMemo, useState } from 'react'
import { threadsOnEarlierLogin } from '@ramu/shared/chat/bulkModelChange'
import {
  loginMoveLabel,
  startLimitLine,
  startMoveLine,
  type LoginMove,
  type StartLimit,
  type StartMove,
} from '@ramu/shared/chat/startLimit'
import type { AgentSettings, UsageReading } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../../../chat/Notifications'
import { useHostWriteAccess } from '../../../composer/useHostWriteAccess'
import { t, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { resumeTime } from '../../../models/limitCopy'
import { useAccountLabel } from '../../../settings/accountNames'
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
 * One button for each login threads wait on: it moves every one of them to the login it names, which Ramu never does by
 * itself. Nothing shows on a device that may only view the host.
 */
export function LoginMoves({ moves }: { moves: LoginMove[] }) {
  useLanguage()
  const { invoke } = useHost()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const labelAccount = useAccountLabel('mention')
  const [busy, setBusy] = useState(false)
  if (viewOnly) return null
  const apply = (move: LoginMove, label: string) => {
    if (!canWrite()) return
    setBusy(true)
    void invoke('agent.configureBulk', move.items)
      .then(({ results }) => {
        // One that started meanwhile, or is on that login already, needs nothing said.
        const refused = results.find((result) => result.status === 'skipped' && result.reason !== 'unchanged')
        if (refused) notifyError(t(refused.message ?? 'Something went wrong'), label)
      })
      .catch((error: unknown) => notifyError(errorText(error), label))
      .finally(() => setBusy(false))
  }
  return moves.map((move) => {
    const words = loginMoveLabel(move.items.length, labelAccount(move.provider, move.accountId))
    const label = t(words.text, words.values)
    return (
      <Button
        key={`${move.provider}:${move.accountId}:${move.items[0]?.taskId}`}
        variant="secondary"
        size="xs"
        className="min-w-0 max-w-full"
        disabled={busy}
        onClick={() => apply(move, label)}
        data-login-move=""
      >
        <span className="truncate">{label}</span>
      </Button>
    )
  })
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
  return move && <LoginMoves moves={[move]} />
}
