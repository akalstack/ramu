import { useEffect, useRef, useState, type RefObject } from 'react'
import { threadsHeldWith, type BulkModelItemRequest } from '@ramu/shared/chat/bulkModelChange'
import { chatMoveLabel, followChoice, type LimitChoice } from '@ramu/shared/chat/startLimit'
import type { AgentSettings } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { openModelList } from './modelPickerRequest'
import { useMoveItems, useMoveName } from './moveItems'
import type { LimitRoute } from './useLimitRoute'

/** Opens the model list of the message box `from` stands beside. */
export function openNearbyModels(from: HTMLElement | null) {
  const trigger = from?.closest('.agent-view, .parked-thread')?.querySelector<HTMLElement>('.model-bar-trigger')
  if (trigger) openModelList(trigger)
}

/** Opens the fallback order in Settings, where no row of it can take over from a model at its limit. */
export function SetUpFallback() {
  useLanguage()
  return (
    <Button
      variant="ghost"
      size="xs"
      className="h-6 min-h-6 flex-none px-2 py-0 text-caption"
      onClick={() =>
        window.dispatchEvent(
          new CustomEvent('ramu:settings', { detail: { section: 'models', target: 'Provider fallback' } }),
        )
      }
    >
      {t('Set up fallback')}
    </Button>
  )
}

/** Where a held chat can go on, and which of the threads held with it go along. */
export type LimitMove = ReturnType<typeof useLimitMove>

/**
 * The move a chat at its limit offers. It is kept apart from the row that draws it, since a model picked in the picker
 * takes the ticked threads along whether or not that row is open.
 */
export function useLimitMove({
  taskId,
  settings,
  route,
  follow,
}: {
  taskId: string
  /** What the chat is held on; null while it is not at a limit, when a picked model takes nothing along. */
  settings: AgentSettings | null
  /** What the host says of it; see `useLimitRoute`. */
  route: LimitRoute | null
  /** Set to what takes the ticked threads along when the person picks a model in the picker instead. */
  follow: RefObject<((next: AgentSettings) => void) | null>
}) {
  const { id: hostId } = useHost()
  const { tasks } = useWorkspace()
  const moveItems = useMoveItems()
  const nameOf = useMoveName()
  const [busy, setBusy] = useState(false)
  // Moving a thread that has done nothing hands nothing over, so those go along unless the person says otherwise.
  const [takesUnbegun, setTakesUnbegun] = useState(true)
  const [takesBegun, setTakesBegun] = useState(false)
  const chat = tasks.find((task) => task.id === taskId)
  const held = chat && settings ? threadsHeldWith(chat, settings, tasks, () => hostId) : { unbegun: [], begun: [] }
  const on: LimitChoice | null = settings && {
    ...settings,
    accountId: settings.accountId ?? chat?.accountId ?? 'default',
  }
  const along = (to: LimitChoice): BulkModelItemRequest[] =>
    [...(takesUnbegun ? held.unbegun : []), ...(takesBegun ? held.begun : [])].map((thread) => ({
      taskId: thread.taskId,
      choice: followChoice(thread.on, to),
    }))

  const latest = useRef<(next: AgentSettings) => void>(() => {})
  latest.current = (next) => {
    const items = along({
      provider: next.provider,
      model: next.model,
      effort: next.effort,
      serviceTier: next.serviceTier ?? 'standard',
      // A provider picked without a login starts on its selected one, which the host fills in.
      accountId: next.accountId ?? (next.provider === on?.provider ? on.accountId : ''),
    })
    if (items.length) void moveItems(items.map(namedLogin), t('Also move waiting threads'))
  }
  const atLimit = !!settings
  useEffect(() => {
    if (!atLimit) return
    follow.current = (next) => latest.current(next)
    return () => {
      follow.current = null
    }
  }, [follow, atLimit])

  const choice = route?.choice
  const words = choice && on && chatMoveLabel(nameOf({ on, to: choice }))
  const label = words ? t(words.text, words.values) : ''
  const move = (to: LimitChoice, said = label) => {
    setBusy(true)
    const { provider, model, effort, serviceTier, accountId } = to
    const own = { taskId, choice: { provider, model, effort, serviceTier, accountId } }
    void moveItems([own, ...along(to)], said).finally(() => setBusy(false))
  }
  return {
    label,
    move: choice && settings ? () => move(choice) : null,
    /** Goes on now on another login of the same provider, which only the person picks. */
    pick: (accountId: string) => {
      if (on) move({ ...on, accountId }, t('Switch login'))
    },
    busy,
    // A thread that may run on one provider only has no order to set up.
    noFallback: !!route?.noFallback && route.noFallback !== 'asks-only',
    held,
    takesUnbegun,
    setTakesUnbegun,
    takesBegun,
    setTakesBegun,
  }
}

/** The button that takes a chat at its limit to the best place with room. */
export function LimitMoveButton({ move }: { move: LimitMove }) {
  useLanguage()
  if (!move.move) return null
  return (
    <Button
      variant="default"
      size="xs"
      className="h-6 min-h-6 min-w-0 max-w-full px-2 py-0 text-caption"
      disabled={move.busy}
      title={t('Continues now with the conversation handed over')}
      onClick={move.move}
    >
      <span className="truncate">{move.label}</span>
    </Button>
  )
}

/**
 * The choices of a chat at its limit: one button for the best place with room, the model picker for any other, and
 * whether the threads held with it go along. Ramu may already have moved to a login billed per use or a row of the
 * fallback order; what is offered here can be another subscription login, so only a press takes it.
 */
export function LimitMoveRow({ move, onPickModel }: { move: LimitMove; onPickModel: () => void }) {
  useLanguage()
  const { busy, held, takesUnbegun, setTakesUnbegun, takesBegun, setTakesBegun } = move
  return (
    <div className="limit-move flex flex-wrap items-center gap-x-2 gap-y-1 px-1 py-1 text-caption" data-limit-move="">
      <LimitMoveButton move={move} />
      <Button
        variant="ghost"
        size="xs"
        className="h-6 min-h-6 flex-none px-2 py-0 text-caption"
        disabled={busy}
        onClick={onPickModel}
      >
        {t('Switch model…')}
      </Button>
      {move.noFallback && <SetUpFallback />}
      {held.unbegun.length > 0 && (
        <Along checked={takesUnbegun} disabled={busy} onChange={setTakesUnbegun}>
          {held.unbegun.length > 1
            ? t('Also move its {0} waiting threads', { 0: held.unbegun.length })
            : t('Also move its waiting thread')}
        </Along>
      )}
      {held.begun.length > 0 && (
        <Along checked={takesBegun} disabled={busy} onChange={setTakesBegun}>
          {held.begun.length > 1
            ? t('Also move {0} threads with work done', { 0: held.begun.length })
            : t('Also move 1 thread with work done')}
        </Along>
      )}
    </div>
  )
}

const namedLogin = ({ taskId, choice }: BulkModelItemRequest): BulkModelItemRequest => {
  const { accountId, ...rest } = choice
  return { taskId, choice: accountId ? choice : rest }
}

/** Whether threads go along with a move, beside its button. */
export function Along({
  checked,
  disabled,
  onChange,
  children,
}: {
  checked: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
  children: string
}) {
  return (
    <label className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
      <Checkbox checked={checked} disabled={disabled} onCheckedChange={(value) => onChange(value === true)} />
      <span className="truncate">{children}</span>
    </label>
  )
}
