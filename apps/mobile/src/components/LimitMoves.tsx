import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import {
  buildBulkUndoItems,
  threadsOnEarlierLogin,
  waitingThreads,
  type BulkModelItemRequest,
} from '@ramu/shared/chat/bulkModelChange'
import { LIMIT_CHOICE_TITLE } from '@ramu/shared/chat/limitPolicy'
import {
  followChoice,
  heldGroups,
  heldKey,
  limitMoveLabel,
  limitMoves,
  moveName,
  startLimitLine,
  startMoveLine,
  waitingThreadsLine,
  type LimitChoice,
  type LimitMove,
  type StartLimit,
  type StartMove,
} from '@ramu/shared/chat/startLimit'
import { noFallbackText } from '@ramu/shared/providers/fallbackRows'
import { modelLabel } from '@ramu/shared/providers/modelLabel'
import type { NoFallbackReason } from '@ramu/shared/providers/routing'
import { providerName } from '@ramu/shared/providers/providers'
import type { AgentSettings, UsageReading } from '@ramu/shared/types'
import { usageWindow } from '@ramu/shared/usage/presentation'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { useAccountLabel } from '../runtime/accountNames'
import { settingsHref } from '../runtime/settingsModel'
import { useStore } from '../runtime/store'
import { showError, showToast } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { BulkModelSheet } from './BulkModelSheet'
import { Option, OptionGroup } from './ChoiceOption'
import { ChevronDown } from '../icons'
import { LoginSheet, useOtherLogins } from './LimitLogins'
import { Button, IconButton, T } from './ui'

type Say = ReturnType<typeof useSay>
type Language = 'en' | 'id'

const windowWords = (limit: StartLimit['limit'], language: Language) =>
  limit ? usageWindow(limit as UsageReading, false, language).toLowerCase() : null

/** The time of day, with the weekday when it is not today. */
export const resetTime = (at: number) => {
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
export function LimitMoves({
  computerId,
  moves,
  beside,
}: {
  computerId: string
  moves: LimitMove[]
  /** What stands after a move's button: the arrow to the provider's other logins. */
  beside?: (move: LimitMove) => ReactNode
}) {
  const say = useSay()
  const store = useStore()
  const moveItems = useMoveItems(computerId)
  const nameOf = useMoveName(computerId)
  const [busy, setBusy] = useState(false)
  if (!mayWrite(store, computerId)) return null
  return moves.map((move) => {
    const words = limitMoveLabel(move.items.length, nameOf(move))
    return (
      <Fragment key={`${move.to.provider}:${move.to.model}:${move.to.accountId}:${move.items[0]?.taskId}`}>
        <Button
          kind="secondary"
          size="sm"
          title={say(words.text, words.values)}
          disabled={busy}
          onPress={() => {
            setBusy(true)
            void moveItems(move.items).finally(() => setBusy(false))
          }}
        />
        {beside?.(move)}
      </Fragment>
    )
  })
}

/**
 * As on the desktop: the other logins of the provider these threads wait on, behind an arrow beside their button or as
 * a button of their own. Picking one moves them all there, each on its own model.
 */
function HeldLogins({
  computerId,
  group: { on, tasks },
  arrow = false,
}: {
  computerId: string
  group: { on: LimitChoice; tasks: Chat[] }
  arrow?: boolean
}) {
  const say = useSay()
  const logins = useOtherLogins(computerId, on)
  const moveItems = useMoveItems(computerId)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<Chat[] | null>(null)
  if (!logins && !picked) return null
  return (
    <>
      {arrow ? (
        <IconButton
          icon={ChevronDown}
          label={say('Choose another login')}
          size={28}
          disabled={busy}
          onPress={() => setOpen(true)}
        />
      ) : (
        <Button kind="secondary" size="sm" title={say('Switch login')} disabled={busy} onPress={() => setOpen(true)} />
      )}
      <LoginSheet
        computerId={computerId}
        logins={logins}
        open={open}
        onClose={() => setOpen(false)}
        onPick={(accountId) => {
          setBusy(true)
          const items = tasks.map((chat) => ({
            taskId: chat.taskId,
            choice: followChoice((chat.startLimit ?? chat.heldAt)!.on, { ...on, accountId }),
          }))
          void moveItems(items).finally(() => setBusy(false))
        }}
        onOtherModel={() => setPicked(tasks)}
      />
      <BulkModelSheet
        target={picked ? { kind: 'selection', chats: picked } : null}
        open={!!picked}
        onClose={() => setPicked(null)}
      />
    </>
  )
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
      <Button kind="link" size="sm" title={say('Switch model…')} onPress={() => setPicked(chats)} />
      <BulkModelSheet
        target={picked ? { kind: 'selection', chats: picked } : null}
        open={!!picked}
        onClose={() => setPicked(null)}
      />
    </>
  )
}

/**
 * Opens what keeps a model at its limit from moving on, in Settings: the choice to wait or stop, else the fallback
 * order.
 */
export function SetUpFallback({ computerId, reason }: { computerId: string; reason: NoFallbackReason }) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  if (!mayWrite(store, computerId)) return null
  const target = reason === 'wait' || reason === 'stop' ? LIMIT_CHOICE_TITLE : 'Fallback order'
  return (
    <Button
      kind="link"
      size="sm"
      title={say('Set up fallback')}
      onPress={() => {
        // Settings shows the computer the phone has selected.
        store.select(computerId)
        router.push(settingsHref('models', target))
      }}
    />
  )
}

/**
 * As on the desktop: one line above the message box for every thread of the chat that waits at a limit, with where one
 * press takes them. `movedWith` is what the chat itself is held on; threads there go along with its own move.
 */
export function WaitingThreadsRow({
  chat,
  movedWith,
}: {
  chat: Chat
  movedWith?: Pick<AgentSettings, 'provider' | 'accountId'>
}) {
  const say = useSay()
  const store = useStore()
  // A thread with work done hands its conversation over, so it goes along only when ticked or when it is all there is.
  const [takesBegun, setTakesBegun] = useState(false)
  const writes = mayWrite(store, chat.computerId)
  const waiting = waitingThreads(
    chat,
    store.chats,
    (entry) => entry.computerId,
    (entry) => entry.taskId,
    writes ? movedWith : undefined,
  )
  if (!waiting) return null
  const { unbegun, begun, until, noFallback } = waiting
  const line = waitingThreadsLine(until.length, until, resetTime)
  const going = [...unbegun, ...(takesBegun || !unbegun.length ? begun : [])]
  const limitOf = (entry: Chat) => entry.startLimit ?? entry.heldAt
  const groups = heldGroups(going, limitOf)
  const moves = limitMoves(going, going, (entry) => entry.taskId, limitOf)
  return (
    <View style={{ gap: space.s, paddingHorizontal: space.m, paddingVertical: space.s }}>
      <T size={font.caption} tone="text2">
        {say(line.text, line.values)}
        {noFallback ? `. ${say(noFallbackText(noFallback))}` : ''}
      </T>
      {writes ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s }}>
          <LimitMoves
            computerId={chat.computerId}
            moves={moves}
            beside={(move) => <HeldLogins computerId={chat.computerId} group={groups.get(heldKey(move.on))!} arrow />}
          />
          {[...groups]
            .filter(([key]) => !moves.some((move) => heldKey(move.on) === key))
            .map(([key, group]) => (
              <HeldLogins key={key} computerId={chat.computerId} group={group} />
            ))}
          <ChooseAnother computerId={chat.computerId} chats={going} />
          {noFallback ? <SetUpFallback computerId={chat.computerId} reason={noFallback} /> : null}
        </View>
      ) : null}
      {writes && unbegun.length && begun.length ? (
        <OptionGroup>
          <Option
            multi
            selected={takesBegun}
            label={
              begun.length > 1
                ? say('Also move {0} threads with work done', { 0: begun.length })
                : say('Also move 1 thread with work done')
            }
            onPress={() => setTakesBegun(!takesBegun)}
          />
        </OptionGroup>
      ) : null}
    </View>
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
