// The routine form's first step: start blank or from a template. A short row of the usable ones, and the whole list with
// a search behind **All templates**, where one still missing a connector offers to connect it.
import { useEffect, useRef, useState } from 'react'
import type { InstalledConnector } from '@ramu/shared/builtInConnectors'
import {
  CONNECT_LABELS,
  routineStarts,
  startStanding,
  type RoutineStart,
  type StartStanding,
} from '@ramu/shared/routineStarts'
import type { RoutineTemplate } from '@ramu/shared/routineTemplates'
import { Button } from '@/components/desktop-button'
import { ChoiceChip, ChoiceChips } from '@/components/choice-group'
import { SearchField } from '@/components/search-field'
import { openToolSettings } from '../connectors/openToolSettings'
import { displayName } from '@ramu/shared/browseCatalog'
import { TrustBadge } from '../plugins/TrustBadge'
import { invokerFor } from '../ipc'
import { t } from '../i18n'
import type { TriggerStates } from './RoutineOptions'

/** How many templates sit beside **Blank** before the rest wait behind **All templates**. */
const QUICK = 4
const BLANK = 'blank'

/** The host's templates and which connectors it has; a list that cannot be read leaves Ramu's ready-made ones. */
export function useRoutineStarts(hostId: string) {
  const [templates, setTemplates] = useState<RoutineTemplate[]>([])
  const [connected, setConnected] = useState<InstalledConnector[] | null>(null)
  useEffect(() => {
    let disposed = false
    const invoke = invokerFor(hostId)
    void invoke('routines.templates').then(
      (next) => !disposed && setTemplates(next ?? []),
      () => !disposed && setTemplates([]),
    )
    void invoke('connectors.list').then(
      (next) => !disposed && setConnected(next ?? null),
      () => !disposed && setConnected(null),
    )
    return () => {
      disposed = true
    }
  }, [hostId])
  return { starts: routineStarts(templates), connected }
}

/** A template's name as shown: Ramu's translated, a plugin's as written. */
export const startLabel = (start: RoutineStart) => (start.plugin ? start.label : t(start.label))

const connectWords = (start: RoutineStart, standing: Extract<StartStanding, { state: 'connect' }>) =>
  standing.connector ? t('Connect {0}', { 0: displayName(standing.connector) }) : t(CONNECT_LABELS[start.needs!])

export function TemplatePicker({
  starts,
  states,
  connected,
  selected,
  hostId,
  open,
  disabled,
  onOpenChange,
  onPick,
}: {
  starts: RoutineStart[]
  states: TriggerStates
  connected: InstalledConnector[] | null
  /** The applied template's id; null is **Blank**. */
  selected: string | null
  /** The host the routine runs on, whose connectors its templates need. */
  hostId: string
  /** Whether the whole list is showing. */
  open: boolean
  disabled: boolean
  onOpenChange: (open: boolean) => void
  onPick: (start: RoutineStart | null) => void
}) {
  const [query, setQuery] = useState('')
  // **Templates** at the top of the page can open the list while the form is scrolled past it.
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) list.current?.scrollIntoView({ block: 'nearest' })
  }, [open])
  const standing = starts.map((start) => ({ start, standing: startStanding(start, states, connected) }))
  const ready = standing.filter((entry) => entry.standing.state === 'ready').map((entry) => entry.start)
  const quick = ready.slice(0, QUICK)
  const chosen = starts.find((start) => start.id === selected)
  if (chosen && !quick.includes(chosen)) quick.push(chosen)
  const needle = query.trim().toLowerCase()
  const found = [
    ...standing.filter((entry) => entry.standing.state === 'ready'),
    ...standing.filter((entry) => entry.standing.state !== 'ready'),
  ].filter(
    ({ start }) =>
      !needle || `${startLabel(start)} ${start.description ?? ''} ${start.prompt}`.toLowerCase().includes(needle),
  )
  const pick = (start: RoutineStart) => {
    onPick(start)
    onOpenChange(false)
    setQuery('')
  }
  return (
    <div className="grid min-w-0 gap-2" role="group" aria-label={t('Start from a template')}>
      <span className="text-caption text-muted-foreground">{t('Start from a template')}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <ChoiceChips
          size="sm"
          className="min-w-0"
          aria-label={t('Template')}
          disabled={disabled}
          value={[selected ?? BLANK]}
          onValueChange={(values) => {
            // Pressing the chosen chip again reports nothing, which changes nothing.
            if (values[0] === BLANK) return onPick(null)
            const start = starts.find((entry) => entry.id === values[0])
            if (start) pick(start)
          }}
        >
          <ChoiceChip value={BLANK}>{t('Blank')}</ChoiceChip>
          {quick.map((start) => (
            <ChoiceChip key={start.id} value={start.id} title={startLabel(start)} className="max-w-64">
              <span className="truncate">{startLabel(start)}</span>
            </ChoiceChip>
          ))}
        </ChoiceChips>
        <Button size="xs" variant="ghost" type="button" aria-expanded={open} onClick={() => onOpenChange(!open)}>
          {t('All templates')}
        </Button>
      </div>
      {open && (
        <div
          ref={list}
          className="grid min-w-0 gap-2 rounded-(--radius-m) border border-(--line) p-2"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.stopPropagation()
            onOpenChange(false)
          }}
        >
          <SearchField value={query} onChange={setQuery} label={t('Search templates')} />
          <ul className="m-0 grid max-h-72 list-none gap-0.5 overflow-y-auto p-0">
            {found.map(({ start, standing }) => (
              <li
                key={start.id}
                className="flex min-w-0 flex-wrap items-center justify-end gap-2 rounded-(--radius-s) px-2 py-1.5"
              >
                <span className={`grid min-w-24 flex-1 ${standing.state === 'ready' ? '' : 'text-muted-foreground'}`}>
                  <span className="flex min-w-0 items-center gap-1.5 text-control">
                    <span className="truncate" title={startLabel(start)}>
                      {startLabel(start)}
                    </span>
                    {start.plugin && <TrustBadge trust={start.plugin.trust} />}
                  </span>
                  {(start.description || standing.state === 'not-watched') && (
                    <span className="line-clamp-2 text-caption text-muted-foreground">
                      {standing.state === 'not-watched'
                        ? t('Connected, but this host cannot watch it yet')
                        : start.plugin
                          ? start.description
                          : t(start.description!)}
                    </span>
                  )}
                </span>
                {standing.state === 'connect' && (
                  <Button
                    size="xs"
                    variant="ghost"
                    type="button"
                    onClick={() => openToolSettings('connectors', undefined, hostId)}
                  >
                    {connectWords(start, standing)}
                  </Button>
                )}
                <Button
                  size="xs"
                  variant="secondary"
                  type="button"
                  disabled={disabled || standing.state !== 'ready'}
                  aria-label={t('Use {0}', { 0: startLabel(start) })}
                  onClick={() => pick(start)}
                >
                  {t('Use')}
                </Button>
              </li>
            ))}
            {found.length === 0 && (
              <li className="px-2 py-1.5 text-caption text-muted-foreground">{t('No template matches.')}</li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}
