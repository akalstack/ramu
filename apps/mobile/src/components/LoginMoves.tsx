import { useMemo, useState } from 'react'
import { useRouter } from 'expo-router'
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
import { usageWindow } from '@ramu/shared/usage/presentation'
import { useSay } from '../i18n'
import { useAccountLabel } from '../runtime/accountNames'
import { settingsHref } from '../runtime/settingsModel'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { Button } from './ui'

type Say = ReturnType<typeof useSay>
type Language = 'en' | 'id'

const windowWords = (limit: StartLimit['limit'], language: Language) =>
  limit ? usageWindow(limit as UsageReading, false, language).toLowerCase() : null

/** The time of day, with the weekday when it is not today. */
const resetTime = (at: number) => {
  const date = new Date(at)
  return date.toLocaleString([], {
    ...(date.toDateString() === new Date().toDateString() ? {} : { weekday: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Why a usage limit keeps a thread from starting, in the reader's words. */
export function startLimitWords(limit: StartLimit, say: Say, language: Language): string {
  const line = startLimitLine(limit, windowWords(limit.limit, language), limit.until ? resetTime(limit.until) : null)
  return say(line.text, line.values)
}

/** Where a limit moved a thread before it began, and why. */
export function startMoveWords(move: StartMove, login: string | null, say: Say, language: Language): string {
  const line = startMoveLine(move, windowWords(move.limit, language), login)
  return say(line.text, line.values)
}

/**
 * As on the desktop: one button for each login threads wait on, moving every one of them to the login it names, which
 * Ramu never does by itself. Nothing shows on a phone that may only view the computer.
 */
export function LoginMoves({ computerId, moves }: { computerId: string; moves: LoginMove[] }) {
  const say = useSay()
  const store = useStore()
  const mention = useAccountLabel(computerId, 'mention')
  const [busy, setBusy] = useState(false)
  if (store.computers.some((pc) => pc.id === computerId && pc.access === 'viewer')) return null
  const apply = (move: LoginMove) => {
    setBusy(true)
    void store
      .invoke(computerId, 'agent.configureBulk', move.items)
      .then(({ results }) => {
        // One that started meanwhile, or is on that login already, needs nothing said.
        const refused = results.find((result) => result.status === 'skipped' && result.reason !== 'unchanged')
        if (refused) showError(say(refused.message ?? 'Something went wrong'))
        return store.refresh(computerId, true)
      })
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  return moves.map((move) => {
    const words = loginMoveLabel(move.items.length, mention(move.provider, move.accountId))
    return (
      <Button
        key={`${move.provider}:${move.accountId}:${move.items[0]?.taskId}`}
        kind="secondary"
        size="sm"
        title={say(words.text, words.values)}
        disabled={busy}
        onPress={() => apply(move)}
      />
    )
  })
}

/** Opens the fallback order in Settings, for a thread no row of it can ever take over. */
export function ChooseFallback() {
  const say = useSay()
  const router = useRouter()
  return (
    <Button
      kind="secondary"
      size="sm"
      title={say('Choose a fallback model')}
      onPress={() => router.push(settingsHref('models', 'Provider fallback'))}
    />
  )
}

/**
 * Under the line that says the person changed a chat's login: the button that moves the threads it started before that
 * and that have not begun to the same login.
 */
export function EarlierLoginMove({
  chat,
  settings,
  at,
}: {
  chat: Chat
  settings: AgentSettings
  at: number | undefined
}) {
  const store = useStore()
  const move = useMemo(
    () =>
      threadsOnEarlierLogin(
        chat,
        { settings, ...(at ? { at } : {}) },
        store.chats,
        (entry) => entry.computerId,
        (entry) => entry.taskId,
      ),
    [chat, settings, at, store.chats],
  )
  return move && <LoginMoves computerId={chat.computerId} moves={[move]} />
}
