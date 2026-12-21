import { useMemo, useState } from 'react'
import { useRouter } from 'expo-router'
import { buildBulkUndoItems, threadsOnEarlierLogin, type BulkModelItemRequest } from '@ramu/shared/chat/bulkModelChange'
import {
  limitMoveLabel,
  moveName,
  startLimitLine,
  startMoveLine,
  type LimitMove,
  type StartLimit,
  type StartMove,
} from '@ramu/shared/chat/startLimit'
import { modelLabel } from '@ramu/shared/providers/modelLabel'
import { providerName } from '@ramu/shared/providers/providers'
import type { AgentSettings, UsageReading } from '@ramu/shared/types'
import { usageWindow } from '@ramu/shared/usage/presentation'
import { useSay } from '../i18n'
import { useAccountLabel } from '../runtime/accountNames'
import { settingsHref } from '../runtime/settingsModel'
import { useStore } from '../runtime/store'
import { showError, showToast } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { BulkModelSheet } from './BulkModelSheet'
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

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Moves chats and threads to the model and login each item names, with Undo for the ones that moved. */
export function useMoveItems(computerId: string) {
  const store = useStore()
  const say = useSay()
  return (items: BulkModelItemRequest[]) => moveItems(store, say, computerId, items)
}

async function moveItems(
  store: ReturnType<typeof useStore>,
  say: Say,
  computerId: string,
  items: BulkModelItemRequest[],
) {
  try {
    const { results } = await store.invoke(computerId, 'agent.configureBulk', items)
    const back = buildBulkUndoItems(results.map((result) => ({ ...result, hostId: computerId })))
    const undo = () =>
      void store
        .invoke(
          computerId,
          'agent.configureBulk',
          back.map(({ taskId, choice }) => ({ taskId, choice })),
        )
        .then(() => store.refresh(computerId, true))
        .catch((error: unknown) => showError(message(error), { again: true }))
    // One that started meanwhile, or is there already, needs nothing said.
    const refused = results.find((result) => result.status === 'skipped' && result.reason !== 'unchanged')
    const action = back.length ? { label: 'undo', run: undo } : undefined
    if (refused)
      showError(say(refused.message ?? 'Something went wrong'), { again: true, ...(action ? { action } : {}) })
    else if (action)
      showToast(
        back.length > 1 ? say('Changed the model of {0} threads', { 0: back.length }) : say('Changed the model'),
        action,
      )
    await store.refresh(computerId, true)
  } catch (error) {
    showError(message(error), { again: true })
  }
}

/** What a move is called on its button: the login where only that changes, else the model. */
export function useMoveName(computerId: string) {
  const store = useStore()
  const mention = useAccountLabel(computerId, 'mention')
  return ({ on, to }: Pick<LimitMove, 'on' | 'to'>): string | null => {
    const model = store.catalogs[computerId]
      ?.find((catalog) => catalog.provider === to.provider)
      ?.models.find((entry) => (to.model ? entry.id === to.model : entry.isDefault))
    const name = model ? modelLabel(model).name : to.model || providerName(to.provider)
    return moveName({ on, to }, name, mention(to.provider, to.accountId))
  }
}

const mayWrite = (store: ReturnType<typeof useStore>, computerId: string) =>
  !store.computers.some((pc) => pc.id === computerId && pc.access === 'viewer')

/**
 * As on the desktop: one button for each place waiting threads can go, moving every one of them there, which Ramu does
 * not do by itself. Nothing shows on a phone that may only view the computer.
 */
export function LimitMoves({ computerId, moves }: { computerId: string; moves: LimitMove[] }) {
  const say = useSay()
  const store = useStore()
  const moveItems = useMoveItems(computerId)
  const nameOf = useMoveName(computerId)
  const [busy, setBusy] = useState(false)
  if (!mayWrite(store, computerId)) return null
  return moves.map((move) => {
    const words = limitMoveLabel(move.items.length, nameOf(move))
    return (
      <Button
        key={`${move.to.provider}:${move.to.model}:${move.to.accountId}:${move.items[0]?.taskId}`}
        kind="secondary"
        size="sm"
        title={say(words.text, words.values)}
        disabled={busy}
        onPress={() => {
          setBusy(true)
          void moveItems(move.items).finally(() => setBusy(false))
        }}
      />
    )
  })
}

/** Any other model or login for threads a limit holds: the sheet that changes several threads at once. */
export function ChooseAnother({ computerId, chats }: { computerId: string; chats: Chat[] }) {
  const say = useSay()
  const store = useStore()
  // The threads it opened on stay in the sheet, though they stop waiting once moved.
  const [picked, setPicked] = useState<Chat[] | null>(null)
  if (!mayWrite(store, computerId) || (!chats.length && !picked)) return null
  return (
    <>
      <Button kind="link" size="sm" title={say('Choose another…')} onPress={() => setPicked(chats)} />
      <BulkModelSheet
        target={picked ? { kind: 'selection', chats: picked } : null}
        open={!!picked}
        onClose={() => setPicked(null)}
      />
    </>
  )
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
  return move && <LimitMoves computerId={chat.computerId} moves={[move]} />
}
