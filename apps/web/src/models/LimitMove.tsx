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
export function openNearbyModels(from: HTMLElement) {
  const trigger = from.closest('.agent-view, .parked-thread')?.querySelector<HTMLElement>('.model-bar-trigger')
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

/**
 * Under the limit line of a held chat: one button for the best place with room, the model picker for any other, and
 * whether the threads held with it go along. Ramu may already have moved to a login billed per use or a row of the
 * fallback order; what is offered here can be another subscription login, so only a press takes it.
 */
export function LimitMoveRow({
  taskId,
  settings,
  route,
  readOnly,
  follow,
}: {
  taskId: string
  settings: AgentSettings
  /** What the host says of it; see `useLimitRoute`. */
  route: LimitRoute | null
  readOnly: boolean
  /** Set to what takes the ticked threads along when the person picks a model in the picker instead. */
  follow: RefObject<((next: AgentSettings) => void) | null>
}) {
  useLanguage()
  const { id: hostId } = useHost()
  const { tasks } = useWorkspace()
  const moveItems = useMoveItems()
  const nameOf = useMoveName()
  const [busy, setBusy] = useState(false)
  // Moving a thread that has done nothing hands nothing over, so those go along unless the person says otherwise.
  const [takesUnbegun, setTakesUnbegun] = useState(true)
  const [takesBegun, setTakesBegun] = useState(false)
  const chat = tasks.find((task) => task.id === taskId)
  const held = chat ? threadsHeldWith(chat, settings, tasks, () => hostId) : { unbegun: [], begun: [] }
  const on: LimitChoice = { ...settings, accountId: settings.accountId ?? chat?.accountId ?? 'default' }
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
      accountId: next.accountId ?? (next.provider === on.provider ? on.accountId : ''),
    })
    if (items.length) void moveItems(items.map(namedLogin), t('Also move waiting threads'))
  }
  useEffect(() => {
    follow.current = (next) => latest.current(next)
    return () => {
      follow.current = null
    }
  }, [follow])

  if (readOnly) return null
  const choice = route?.choice
  const words = choice && chatMoveLabel(nameOf({ on, to: choice }))
  const label = words ? t(words.text, words.values) : ''
  const move = (to: LimitChoice) => {
    setBusy(true)
    const { provider, model, effort, serviceTier, accountId } = to
    const own = { taskId, choice: { provider, model, effort, serviceTier, accountId } }
    void moveItems([own, ...along(to)], label).finally(() => setBusy(false))
  }
  return (
    <div className="limit-move flex flex-wrap items-center gap-x-2 gap-y-1 px-1 py-1 text-caption" data-limit-move="">
      {choice && (
        <Button
          variant="default"
          size="xs"
          className="h-6 min-h-6 min-w-0 max-w-full px-2 py-0 text-caption"
          disabled={busy}
          title={t('Continues now with the conversation handed over')}
          onClick={() => move(choice)}
        >
          <span className="truncate">{label}</span>
        </Button>
      )}
      <Button
        variant="ghost"
        size="xs"
        className="h-6 min-h-6 flex-none px-2 py-0 text-caption"
        disabled={busy}
        onClick={(event) => openNearbyModels(event.currentTarget)}
      >
        {t('Choose another…')}
      </Button>
      {route?.noFallback && <SetUpFallback />}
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
