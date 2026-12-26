import { HostLabel } from '@/components/host-picker'
import { GHOST_BUTTON_CLASS } from '@/components/button-classes'
import { chatTargetTitle } from '@ramu/shared/chat/chatTargets'
import { cn } from 'cn'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input, Textarea } from '@/components/desktop-input'
import { ListDetail } from '@/components/list-detail'
import { openRoutineBeside, showRoutine } from './routineLinks'
import { TranscriptRow } from '../chat/TranscriptRow'
import { LoadingLine } from '@/components/loading-line'
import { useLoadState } from '../lib/useLoadState'
import { errorText } from '../lib/errors'
import { t, useLanguage, formatLocale } from '../i18n'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { systemTimezone } from '@ramu/shared/workspace/timezone'
import { Dialog, Dropdown, Menu, timeAgo } from '../Menu'
import { Checkbox } from '@/components/desktop-checkbox'
import { Button } from '@/components/desktop-button'
import {
  ArrowRightLeft,
  CalendarClock,
  CircleX,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  MessagesSquare,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  Webhook,
  X,
  Zap,
} from '@/icons'
import { StatusGlyph } from '@/components/status-glyph'
import { PAGE_EMPTY_CLASS, PageTabs } from '@/components/page-tabs'
import { DETAIL_COLUMN_CLASS, DetailHeader, PageHeader, ToolbarButton } from '@/components/page-header'
import { Row, RowSection } from '@/components/list-row'
import { InlineNote } from '@/components/inline-note'
import { OfflineHostsLine, useOfflineEmpty } from '@/components/offline-hosts'
import { useAwayHosts } from '../workspace/awayHosts'
import { CHIP_CLASS } from '@/components/button-classes'
import { runGlyph, runTone } from '@ramu/shared/routineRuns'
import { runStepText } from '@ramu/shared/routineSteps'
import { RoutineStepsEditor } from './RoutineSteps'
import { DeliveryField } from './DeliveryField'
import { TemplatePicker, startLabel, useRoutineStarts } from './RoutineTemplates'
import {
  applyStart,
  eventChoices,
  eventRule,
  eventValue,
  filledFields,
  replacesTyped,
  routineNameFor,
  undoStart,
  whenKind,
  type AppliedStart,
  type FilledField,
  type RoutineStart,
  type WhenKind,
} from '@ramu/shared/routineStarts'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { WebhookFields, WebhookPanel } from './WebhookTrigger'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { DateTime, Info } from 'luxon'
import {
  NO_PROJECT,
  type Routine,
  type RoutineCopy,
  type RoutineInput,
  type RoutineRule,
  type RoutineRun,
  type RoutineFailoverStatus,
} from '@ramu/shared/types'
import { AgentControls } from '../chat/AgentControls'
import { LoginPicker } from '../models/LoginPicker'
import { routineAgent } from '@ramu/shared/chat/threadProviders'
import { ProviderIcon } from '../models/ProviderIcon'
import { useModelSets } from '../models/ModelSets'
import { useHostRuntime, useWorkspace, useWorkspacesOf } from '../workspace/workspace'
import { HostContent } from '../workspace/HostContent'
import { HostProvider, useHost } from '../workspace/HostProvider'
import { useComputers } from '../workspace/computers'
import { invokerFor } from '../ipc'
import { storeForHost } from '../hostStorage'
import { useCursorPages } from '../lib/useCursorPages'
import { useViewOnly } from '../composer/useViewOnly'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { notifyError } from '../chat/Notifications'
import { useHostSelection } from '../workspace/HostSelection'
import { formatKeys } from '../commands'
import {
  byNextRun,
  describeRule,
  saveProblem,
  type SaveProblem,
  RUN_LABELS,
  routineLead,
  routineNextLabel,
  defaultRoutineInput,
  threadRoutineInput,
  onceIso,
  onceLocalValue,
  ruleForKind,
  setWeekday,
  shortRunTime,
  scheduleChoices,
} from './routineForm'
import {
  inputForKind,
  KIND_CHOICES,
  KIND_FACTS,
  KIND_TAGS,
  routineKind,
  switchKind,
  type Carried,
  type RoutineKind,
} from '@ramu/shared/routineKind'
import { DestinationField } from './DestinationField'
import { isConversation } from '@ramu/shared/chat/conversations'
import {
  destinationFlag,
  destinationLost,
  destinationNote,
  ownThreadText,
  routineDestination,
  withDestination,
} from '@ramu/shared/routineDestination'
import { ForgeTriggerFields } from './ForgeTriggerFields'
import { CheckTriggerFields, checkStatusLine } from './CheckTriggerFields'
import { ConnectorFields, ReminderTiming, RoutineScope, useTriggerStates } from './RoutineOptions'
import { asksWhichTimes, filterRoutines, untimedRule } from '@ramu/shared/routineTriggers'
import { isWait, waitLabel } from '@ramu/shared/routineWaits'
import { BrandIcon } from '@/components/brand-icon'
import { onRoutineChanges } from '../workspace/hostChanges'
import { onHostEvent } from '../workspace/workspace'

export function formatRoutineTime(at: number | null, zone: string): string {
  return at === null
    ? t('No upcoming run')
    : DateTime.fromMillis(at, { zone, locale: formatLocale() }).toFormat('ccc, LLL d · HH:mm ZZZZ')
}
export function useRoutines() {
  useLanguage()
  const [routines, setRoutines] = useState<Routine[]>([]),
    [runs, setRuns] = useState<RoutineRun[]>([])
  const [loading, setLoading] = useState(true)
  const [failover, setFailover] = useState<RoutineFailoverStatus | null>(null)
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const reload = useCallback(async () => {
    try {
      const [s, r, f] = await Promise.all([invoke('routines.list'), invoke('routines.runs'), readFailover(invoke)])
      setRoutines(s)
      setRuns(r)
      setFailover(f)
    } finally {
      setLoading(false)
    }
  }, [invoke])
  useEffect(() => {
    void reload().catch((e) => notifyError(errorText(e), 'Routines'))
    return onRoutineChanges(on, () => void reload().catch(() => {}))
  }, [reload, on])
  return { routines, runs, failover, reload, loading }
}
/** Where a host's routines fail over to; null when it could not be read. */
const readFailover = (invoke: ReturnType<typeof useHost>['invoke']) => invoke('routines.failover').catch(() => null)

/** What the section knows of one host's routines; `known` once they have been read, or last seen while it is offline. */
interface HostRoutines {
  routines: Routine[]
  runs: RoutineRun[]
  failover: RoutineFailoverStatus | null
  known: boolean
  /** When they were last read on this device; null when they never were, or before times were kept. */
  readAt: number | null
  reload: () => Promise<unknown>
}

/** Which routine is open, and on which host. */
type RoutinePick = { host: string; id: string }
/** What the editor holds: a routine to change, a new one, or a new one sending into a thread. */
type RoutineEditing = {
  host: string
  target: Routine | 'new' | RoutineThread
  /** Show the whole template list, as **Templates** asks for. */
  templates?: boolean
}

/** Whether a key press belongs to a field being typed in, which the list's own keys leave alone. */
const typing = (target: EventTarget) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || !!target.closest('input, textarea, select, [role="combobox"], [role="menu"]'))

/**
 * Routines: every routine across the listed hosts in a list grouped by host (an offline one listed as last seen), the
 * copies this host stands by for, and the chosen routine beside the list with its schedule, runs and actions, or the
 * editor. Each routine lives on, and is fired by, its host; the sidebar's host filter applies here as it does to threads.
 */
export function RoutinesPage({
  createRequested = false,
  onCreateHandled,
}: {
  createRequested?: boolean
  onCreateHandled?: () => void
}) {
  useLanguage()
  const own = useHost().id
  const { select } = useHostSelection()
  const computers = useComputers()
  const scope = computers?.scope ?? null
  const showOwn = !scope || scope === own
  // An offline host still lists its routines as last seen, as the phone does; acting on them waits for it.
  const others = (computers?.computers ?? []).filter(
    (computer) => computer.id !== own && computer.status !== 'rejected' && (!scope || computer.id === scope),
  )
  const hosts = [
    ...(showOwn ? [{ id: own, name: computers?.computers.find((c) => c.id === own)?.name ?? '', offline: false }] : []),
    ...others.map((computer) => ({ id: computer.id, name: computer.name, offline: computer.status !== 'connected' })),
  ]
  // A new routine starts on the host in view; its Runs on still moves it.
  const newHost = showOwn ? own : scope!
  const [data, setData] = useState<Record<string, HostRoutines>>({})
  const report = useCallback((host: string, entry: HostRoutines) => {
    setData((current) => ({ ...current, [host]: entry }))
  }, [])
  const [picked, setPicked] = useState<RoutinePick | null>(null)
  const [editing, setEditing] = useState<RoutineEditing | null>(null)
  const [filter, setFilter] = useState<'all' | 'reminders'>('all')
  const [busy, setBusy] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!createRequested) return
    setEditing({ host: newHost, target: 'new' })
    onCreateHandled?.()
  }, [createRequested, onCreateHandled, newHost])
  const ownRoutines = data[own]?.routines
  useEffect(() => {
    const onRoutine = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: string; thread?: RoutineThread } | undefined>).detail
      const id = detail?.id
      if (id) {
        setPicked({ host: own, id })
        const routine = ownRoutines?.find((entry) => entry.id === id)
        setEditing(routine ? { host: own, target: routine } : null)
      } else setEditing({ host: own, target: detail?.thread ?? 'new' })
    }
    window.addEventListener('ramu:routine', onRoutine)
    return () => window.removeEventListener('ramu:routine', onRoutine)
  }, [own, ownRoutines])

  const viewOnly = useViewOnly()
  const links = hosts.map(({ id, name }) => ({
    id,
    name,
    status: others.find((computer) => computer.id === id)?.status ?? ('connected' as const),
  }))
  const away = useAwayHosts(links)
  const offline = {
    hosts: links,
    away,
    saved: (id: string) => {
      const entry = data[id]
      return entry && (entry.readAt || entry.routines.length) ? { at: entry.readAt } : null
    },
  }
  const offlineEmpty = useOfflineEmpty(offline, <CalendarClock />)
  const listed = hosts.map((host) => ({
    ...host,
    routines: byNextRun(filterRoutines(data[host.id]?.routines ?? [], filter)),
    runs: data[host.id]?.runs ?? [],
  }))
  const load = useLoadState({
    hasData: hosts.some((host) => !!data[host.id]?.routines.length),
    loading: hosts.some((host) => !data[host.id]?.known),
  })
  const none = load.state === 'empty'
  const copies = (showOwn && filter === 'all' && data[own]?.failover?.copies) || []
  // With nothing to list, the editor takes the page instead of sitting beside an empty column.
  const alone = !!editing && none && !copies.length
  // The list's order, which the arrow keys walk; with nothing chosen the first routine is the one shown.
  const order = listed.flatMap((host) => host.routines.map((routine) => ({ host: host.id, id: routine.id })))
  const shown =
    (picked && order.find((entry) => entry.host === picked.host && entry.id === picked.id)) ?? order[0] ?? null
  const shownData = shown ? data[shown.host] : undefined
  const shownRoutine = shown ? shownData?.routines.find((routine) => routine.id === shown.id) : undefined
  const shownHost = hosts.find((host) => host.id === shown?.host)
  const blocked = busy || viewOnly || !!shownHost?.offline

  const choose = (entry: RoutinePick) => {
    setEditing(null)
    setPicked(entry)
  }
  const act = async (host: string, work: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await work()
      await data[host]?.reload()
    } catch (e) {
      notifyError(errorText(e), t('Routines'))
    } finally {
      setBusy(false)
    }
  }
  const runNow = (host: string, routine: Routine) =>
    void act(host, () => invokerFor(host)('routines.runNow', routine.id))
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (editing || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || typing(event.target))
      return
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && order.length) {
      event.preventDefault()
      const at = shown ? order.findIndex((entry) => entry.host === shown.host && entry.id === shown.id) : -1
      const next = order[Math.min(order.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))]
      if (!next) return
      choose(next)
      list.current?.querySelector<HTMLElement>(`[data-routine="${CSS.escape(`${next.host}:${next.id}`)}"]`)?.focus()
      return
    }
    if (!shown || !shownRoutine || blocked) return
    if ((event.key === 'r' || event.key === 'R') && !isWait(shownRoutine)) {
      event.preventDefault()
      runNow(shown.host, shownRoutine)
    } else if (event.key === 'e' || event.key === 'E') {
      event.preventDefault()
      setEditing({ host: shown.host, target: shownRoutine })
    }
  }

  return (
    <div className="routines-page flex min-h-0 min-w-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      {hosts.map((host) => (
        <HostProvider key={host.id} hostId={host.id}>
          {host.id === own ? (
            <OwnRoutines onData={report} />
          ) : (
            <OtherHostRoutines offline={host.offline} onData={report} />
          )}
        </HostProvider>
      ))}
      <PageHeader
        icon={CalendarClock}
        title={t('Routines')}
        tabs={
          <PageTabs
            label={t('Show')}
            value={filter}
            onChange={setFilter}
            tabs={[
              { value: 'all', label: t('All') },
              { value: 'reminders', label: t('Reminders') },
            ]}
          />
        }
        actions={
          <>
            <ToolbarButton
              disabled={viewOnly}
              onClick={() =>
                // An open new routine keeps what was typed in it; anything else gives way to a new one.
                setEditing((current) =>
                  current?.target === 'new'
                    ? { ...current, templates: true }
                    : { host: newHost, target: 'new', templates: true },
                )
              }
            >
              {t('Templates')}
            </ToolbarButton>
            {!none && (
              <Button
                title={viewOnly ? t(VIEW_ONLY_WRITE_NOTICE) : undefined}
                disabled={viewOnly}
                onClick={() => setEditing({ host: newHost, target: 'new' })}
              >
                <Plus size={14} />
                {t('New routine')}
                <kbd className="max-[820px]:hidden">{formatKeys('mod+n')}</kbd>
              </Button>
            )}
          </>
        }
      />
      <ListDetail
        listClassName={alone ? 'hidden' : undefined}
        label={t('Routines')}
        onClose={editing ? () => setEditing(null) : undefined}
        onBack={() => {
          setEditing(null)
          setPicked(null)
        }}
        chosen={!!editing || (!!picked && shown?.id === picked.id && shown.host === picked.host)}
        list={
          <div
            ref={list}
            role="list"
            aria-label={t('Routines')}
            className="flex min-h-0 flex-1 flex-col overflow-auto px-3 pt-1 pb-3"
          >
            <OfflineHostsLine
              {...offline}
              note={t('Its routines run once it is back, unless another host stands by for them.')}
            />
            {offlineEmpty}
            {load.state === 'first-load' && <LoadingLine />}
            {listed
              .filter((host) => host.routines.length)
              .map((host) => (
                <RowSection
                  key={host.id}
                  title={host.name}
                  lead={<HostDot offline={away.has(host.id)} />}
                  count={host.routines.length}
                >
                  {host.routines.map((routine) => (
                    <RoutineRow
                      key={`${host.id}:${routine.id}`}
                      id={`${host.id}:${routine.id}`}
                      routine={routine}
                      lastRun={host.runs.find((run) => run.routineId === routine.id)}
                      selected={!editing && shown?.host === host.id && shown.id === routine.id}
                      offline={away.has(host.id)}
                      onSelect={() => choose({ host: host.id, id: routine.id })}
                    />
                  ))}
                </RowSection>
              ))}
            {copies.length > 0 && <StandbyCopies copies={copies} />}
            {none && !editing && !offlineEmpty && (
              <RoutineEmpty viewOnly={viewOnly} onCreate={() => setEditing({ host: newHost, target: 'new' })} />
            )}
            {load.state !== 'first-load' && filter === 'reminders' && listed.every((host) => !host.routines.length) && (
              <p className="m-0 px-2 py-3 text-caption text-muted-foreground">
                {t('No reminders. Say "remind me…" in a project, or give a routine a message for you.')}
              </p>
            )}
          </div>
        }
        detail={
          editing || (shownRoutine && shown && shownData) ? (
            <div className={cn(DETAIL_COLUMN_CLASS, 'max-w-[820px] gap-4', alone && 'mx-auto')}>
              {editing ? (
                <HostProvider hostId={editing.host}>
                  <RoutineEditor
                    key={editing.target === 'new' ? 'new' : editing.target.id}
                    templatesOpen={!!editing.templates}
                    onTemplatesOpen={(templates) => setEditing((current) => current && { ...current, templates })}
                    routine={editing.target === 'new' || !('rule' in editing.target) ? undefined : editing.target}
                    thread={editing.target !== 'new' && !('rule' in editing.target) ? editing.target : undefined}
                    onClose={() => setEditing(null)}
                    onSaved={() => {
                      const host = editing.host
                      setEditing(null)
                      void data[host]?.reload().catch(() => {})
                    }}
                  />
                </HostProvider>
              ) : shownRoutine && shown && shownData ? (
                <RoutineOnHost host={shown.host}>
                  <RoutineDetail
                    key={`${shown.host}:${shownRoutine.id}`}
                    routine={shownRoutine}
                    runs={shownData.runs.filter((run) => run.routineId === shownRoutine.id)}
                    failover={shownData.failover}
                    offline={!!shownHost?.offline}
                    hostName={shownHost?.name ?? ''}
                    busy={blocked}
                    onAct={(work) => act(shown.host, work)}
                    onRunNow={() => runNow(shown.host, shownRoutine)}
                    onEdit={() => setEditing({ host: shown.host, target: shownRoutine })}
                    onOpenRun={(run) => {
                      if (run.taskId)
                        select(shown.host, {
                          kind: 'task',
                          taskId: run.taskId,
                          ...(run.sessionId ? { sessionId: run.sessionId } : {}),
                        })
                    }}
                  />
                </RoutineOnHost>
              ) : null}
            </div>
          ) : null
        }
      />
    </div>
  )
}

/** A host's state beside its name: a green dot while it answers, a hollow ring while it is offline. */
function HostDot({ offline }: { offline: boolean }) {
  return (
    <span
      aria-hidden
      className={
        offline
          ? 'size-1.5 flex-none rounded-full shadow-[inset_0_0_0_1.5px_var(--text-3)]'
          : 'size-1.5 flex-none rounded-full bg-(--ok)'
      }
    />
  )
}

/** A routine in the list: what starts it or its run under way, its name, how its last run went, and when it runs next. */
function RoutineRow({
  id,
  routine: s,
  lastRun,
  selected,
  offline,
  onSelect,
}: {
  id: string
  routine: Routine
  lastRun: RoutineRun | undefined
  selected: boolean
  offline: boolean
  onSelect: () => void
}) {
  useLanguage()
  const idle = s.state !== 'active'
  const lead = routineLead(s, lastRun)
  const destination = s.destination ?? null
  const flag = destinationFlag(destination)
  const agent = routineAgent(s)
  const state = lastRun ? (
    lastRun.status === 'running' ? (
      [t('Running'), lastRun.step && runStepText(lastRun.step, t)].filter(Boolean).join(' · ')
    ) : lastRun.status === 'needs-input' ? (
      <span className="text-(--need)">{t('Needs input')}</span>
    ) : runTone(lastRun.status) === 'bad' ? (
      <>
        <span className="text-(--bad)">{t('Last run failed')}</span> · {timeAgo(lastRun.dueAt)}
      </>
    ) : (
      t('Last run {status} · {when}', { status: t(lastRun.status), when: timeAgo(lastRun.dueAt) })
    )
  ) : isWait(s) ? (
    waitLabel(s, t, formatLocale())
  ) : s.deliver ? (
    chatTargetTitle(s.deliver)
  ) : (
    describeRule(s.rule, t, weekdayName)
  )
  // What it does and costs, then where it runs; a destination that is gone says so in its place.
  const reason = flag ? (
    <span className="text-(--bad)">{t(flag)}</span>
  ) : (
    <>
      {agent && (
        <span
          className="mr-1 inline-block align-[-2px] opacity-80"
          title={agent.label}
          role="img"
          aria-label={agent.label}
        >
          <ProviderIcon provider={agent.provider} size={12} />
        </span>
      )}
      {t(KIND_TAGS[routineKind(s)])} ·{' '}
      {destination?.title && (
        <>{t(destination.kind === 'chat' ? 'In project {0}' : 'In thread {0}', { 0: destination.title })} · </>
      )}
      {state}
    </>
  )
  return (
    <Row
      data-routine={id}
      lead={
        lead === 'running' ? (
          <StatusGlyph status="running" label={t('running')} />
        ) : lead === 'needs-you' ? (
          <StatusGlyph status="needs-you" label={t('needs-input')} />
        ) : lead === 'webhook' ? (
          <Webhook size={15} />
        ) : lead === 'forge' ? (
          <BrandIcon brand="github" />
        ) : lead === 'checks' ? (
          <CircleX size={15} />
        ) : (
          <CalendarClock size={15} />
        )
      }
      title={<span className={idle ? 'text-(--text-3)' : undefined}>{s.name}</span>}
      lines={2}
      reason={reason}
      meta={routineNextLabel(s, t, formatLocale())}
      tooltip={s.nextRunAt !== null && !idle ? formatRoutineTime(s.nextRunAt, s.timezone) : undefined}
      selected={selected}
      offline={offline}
      onClick={onSelect}
    />
  )
}

/** An ISO weekday (1 is Monday) in the reader's language. */
const weekdayName = (day: number) => Info.weekdays('short', { locale: formatLocale() })[day - 1] ?? String(day)

/** Upcoming runs the detail shows as chips. */
const UPCOMING = 3

/**
 * A routine read on its own host, so its project and threads are found there; one that is away has no store to read, and
 * shows what the list already holds.
 */
function RoutineOnHost({ host, children }: { host: string; children: ReactNode }) {
  return (
    <HostContent host={host} fallback={<HostProvider hostId={host}>{children}</HostProvider>}>
      {children}
    </HostContent>
  )
}

/**
 * The chosen routine beside the list: where and how it runs, its actions (Run now first), any note about it, its
 * prompt, its schedule with the next few runs, and its recent runs with a way into each run's thread.
 */
export function RoutineDetail({
  routine: s,
  runs,
  failover,
  offline,
  hostName,
  busy,
  onAct,
  onRunNow,
  onEdit,
  onOpenRun,
}: {
  routine: Routine
  runs: RoutineRun[]
  failover: RoutineFailoverStatus | null
  offline: boolean
  hostName: string
  /** Acting waits: a change is under way, this device only views, or the routine's host is offline. */
  busy: boolean
  onAct: (work: () => Promise<unknown>) => Promise<void>
  onRunNow: () => void
  onEdit: () => void
  onOpenRun: (run: RoutineRun) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const viewOnly = useViewOnly()
  const webhook = s.rule.kind === 'webhook'
  const forge = s.rule.kind === 'forge'
  const checks = s.rule.kind === 'checks'
  const timed = !untimedRule(s.rule)
  const agent = routineAgent(s)
  const wait = isWait(s)
  // Its whole history from the host, a page at a time; the recent list shared by every routine refreshes it.
  const history = useCursorPages({
    key: s.id,
    // A new run or any run changing is what moves the history; the list itself is rebuilt every render.
    refresh: runs.map((run) => `${run.id}:${run.status}`).join(),
    load: (cursor) => invoke('routines.runsPage', s.id, cursor, RUN_PAGE),
    id: (run) => run.id,
    fallback: () => runs,
  })
  const shownRuns = history.loaded ? history.items : runs.slice(0, RUN_PAGE)
  // The next few times it fires, as the editor previews them; only while it is on and runs by the clock.
  const [upcoming, setUpcoming] = useState<number[]>([])
  const ruleKey = JSON.stringify(s.rule)
  useEffect(() => {
    if (!timed || s.state !== 'active' || offline) return
    let disposed = false
    void invoke('routines.preview', s.rule, s.timezone).then(
      (dates) => {
        if (!disposed) setUpcoming(dates.slice(0, UPCOMING))
      },
      () => {},
    )
    return () => {
      disposed = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the rule's content; the routine object is rebuilt on every reload
  }, [ruleKey, s.timezone, s.state, s.nextRunAt, timed, offline, invoke])
  const [requestsOpen, setRequestsOpen] = useState(false)
  const project =
    s.projectId === NO_PROJECT
      ? null
      : (ws.projects.find((p) => p.id === s.projectId)?.name ?? t('Unavailable repository'))
  const isolated = s.workspaceId && (ws.workspaces.find((w) => w.id === s.workspaceId)?.name ?? t('Isolated workspace'))
  const standby = failover?.standbys[s.id]
  const standbyName = standby ? (failover?.links.find((link) => link.hostId === standby)?.name ?? standby) : null
  const targetTask = ws.tasks.find((task) => task.id === s.targetTaskId)
  const destination = routineDestination(s, targetTask)
  const note = destinationNote(destination)
  const kind = routineKind(s)
  const eachRun = [
    s.steps?.length ? t('steps: {0}', { 0: s.steps.length + 1 }) : null,
    // A chat or thread it sends into keeps its own access.
    destination ? null : s.readOnly ? t('read only') : t('read and write'),
  ].filter(Boolean)
  // The destination already links to the chat it was asked in.
  const source = s.sourceTaskId === s.targetTaskId ? undefined : ws.tasks.find((task) => task.id === s.sourceTaskId)
  const zone = webhook || forge || checks || s.timezone === systemTimezone() ? null : s.timezone
  return (
    <article className="routine-card flex min-w-0 flex-col gap-4" aria-label={s.name}>
      <DetailHeader
        lead={
          <>
            <span className="flex flex-none [&_svg]:size-3.5" aria-hidden="true">
              {webhook ? <Webhook /> : forge ? <BrandIcon brand="github" /> : checks ? <CircleX /> : <CalendarClock />}
            </span>
            <span className="min-w-0 truncate">
              {webhook ? t('On request') : forge ? t('On GitHub') : checks ? t('On CI') : t('Schedule')}
            </span>
          </>
        }
        actions={
          failover && (
            <>
              <HostLabel name={failover.hostName} />
              {standbyName && (
                <span className="min-w-0 truncate" title={standbyName}>
                  {t('Standby: {0}', { 0: standbyName })}
                </span>
              )}
            </>
          )
        }
        title={s.name}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {wait ? (
          // A wait runs on its event or at its deadline; the only thing to do before then is call it off.
          <Button
            variant="outline"
            aria-label={t('Cancel {0}', { 0: s.name })}
            title={viewOnly ? t(VIEW_ONLY_WRITE_NOTICE) : undefined}
            disabled={busy}
            onClick={() => void onAct(() => invoke('routines.delete', s.id))}
          >
            {t('Cancel')}
          </Button>
        ) : (
          <Button
            variant="default"
            aria-label={t('Run {0} now', { '0': s.name })}
            title={viewOnly ? t(VIEW_ONLY_WRITE_NOTICE) : undefined}
            disabled={busy}
            onClick={onRunNow}
          >
            <Zap size={14} />
            {t('Run now')}
            <kbd>R</kbd>
          </Button>
        )}
        {s.state !== 'completed' && !wait && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void onAct(() => invoke('routines.pause', s.id, s.state !== 'paused'))}
          >
            {s.state === 'paused' ? <Play size={14} /> : <Pause size={14} />}
            {s.state === 'paused' ? t('Resume') : t('Pause')}
          </Button>
        )}
        <Button variant="outline" disabled={busy} onClick={onEdit}>
          <Pencil size={14} />
          {t('Edit')}
          <kbd>E</kbd>
        </Button>
        <span className="min-w-0 flex-1" />
        {!webhook && failover && failover.links.length > 0 && (
          <Menu
            label={t('Move {0} to another host', { 0: s.name })}
            icon={
              <>
                <ArrowRightLeft size={13} />
                {t('Move to')}
                <ChevronDown size={13} />
              </>
            }
            className={GHOST_BUTTON_CLASS}
            align="end"
            disabled={busy}
            items={[
              { key: 'heading', heading: t('Move to') },
              ...failover.links.map((link) => ({
                key: link.id,
                label: link.name,
                onSelect: () => void onAct(() => invoke('routines.move', s.id, link.id)),
              })),
            ]}
          />
        )}
        {!wait && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('Delete {0}', { '0': s.name })}
            title={t('Delete')}
            disabled={busy}
            onClick={() => {
              if (confirm(t('Delete “{name}”? Its run threads will remain.', { name: s.name })))
                void onAct(() => invoke('routines.delete', s.id))
            }}
          >
            <Trash2 size={14} />
          </Button>
        )}
      </div>
      {offline && (
        <InlineNote>{t('Offline · last known routines. They run on {0} once it is back.', { 0: hostName })}</InlineNote>
      )}
      {s.movedFrom && (
        <InlineNote
          icon={<ArrowRightLeft className="text-(--need)" />}
          actions={
            <>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void onAct(() => invoke('routines.moveBack', s.id))}
              >
                {t('Move back')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void onAct(() => invoke('routines.dismissMoved', s.id))}
              >
                {t('Dismiss')}
              </Button>
            </>
          }
        >
          {t('{0} moved to {1} while {2} was offline.', {
            0: s.name,
            1: failover?.hostName ?? t('this host'),
            2: s.movedFrom.hostName,
          })}
        </InlineNote>
      )}
      {s.state === 'paused' && s.pausedReason && (
        <p className="routine-paused m-0 text-caption text-bad" role="status">
          {s.pausedReason}
        </p>
      )}
      {(s.prompt.trim() || s.message?.trim()) && (
        <p className="routine-prompt m-0 rounded-(--radius-row) bg-(--sunken) px-3 py-2.5 text-body leading-[1.55] whitespace-pre-wrap text-foreground shadow-[inset_0_0_0_1px_var(--line)] [overflow-wrap:anywhere]">
          {s.prompt.trim() || s.message}
        </p>
      )}
      <section aria-label={t('Schedule')} className="flex flex-col">
        <h2 className="m-0 flex h-[26px] items-center text-caption font-semibold text-(--text-3)">{t('Schedule')}</h2>
        <dl className="m-0 grid grid-cols-[120px_minmax(0,1fr)] gap-y-0.5">
          <Fact label={t('What it does')}>{t(KIND_FACTS[kind])}</Fact>
          <Fact label={t('Runs')}>
            {describeRule(s.rule, t, weekdayName)}
            {wait && <span className="text-(--text-3)"> · {waitLabel(s, t, formatLocale())}</span>}
            {zone && <span className="text-(--text-3)"> · {zone}</span>}
          </Fact>
          {timed && s.state === 'active' && upcoming.length > 0 && (
            <Fact label={t('Upcoming')}>
              <span className="flex flex-wrap gap-1.5">
                {upcoming.map((at) => (
                  <span key={at} className={CHIP_CLASS} title={formatRoutineTime(at, s.timezone)}>
                    {shortRunTime(at, s.timezone, t, formatLocale())}
                  </span>
                ))}
              </span>
            </Fact>
          )}
          {timed && (
            <Fact label={t('Missed runs')}>
              <span className="text-muted-foreground">
                {s.missedPolicy === 'skip' ? t('Skip missed occurrences') : t('Run the latest missed occurrence once')}
              </span>
            </Fact>
          )}
          {checks && (
            <Fact label={t('CI')}>
              <span
                className={
                  s.checkStatus && s.checkStatus.state !== 'watching' ? 'text-(--bad)' : 'text-muted-foreground'
                }
              >
                {s.checkStatus ? checkStatusLine(s.checkStatus) : t('Looks at CI within a few minutes.')}
              </span>
            </Fact>
          )}
          {kind === 'message' ? (
            <Fact label={t('Sends to')}>
              <span className="text-muted-foreground [overflow-wrap:anywhere]">
                {s.deliver ? chatTargetTitle(s.deliver) : t('You, as a notification and in Needs you')}
              </span>
            </Fact>
          ) : (
            <Fact label={t('Runs in')}>
              {destination ? (
                <span className="flex w-full min-w-0 flex-col items-start gap-0.5">
                  {targetTask ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="-ml-2 max-w-full"
                      title={destination.kind === 'chat' ? t('Open project') : t('Open thread')}
                      onClick={() => ws.openTask(targetTask.id)}
                    >
                      {destination.kind === 'chat' ? <MessageSquare size={13} /> : <MessagesSquare size={13} />}
                      <span className="truncate">{destination.title}</span>
                    </Button>
                  ) : (
                    <span className="[overflow-wrap:anywhere]">
                      {destination.title ?? t('Deleted project or thread')}
                    </span>
                  )}
                  <span className="text-caption text-muted-foreground">
                    {[destination.kind === 'chat' ? t('Project') : t('Thread'), project].filter(Boolean).join(' · ')}
                  </span>
                  {note && (
                    <span
                      role="alert"
                      className={`text-caption ${destinationLost(destination) ? 'text-bad' : 'text-muted-foreground'}`}
                    >
                      {t(note)}
                    </span>
                  )}
                </span>
              ) : (
                <span className="text-muted-foreground [overflow-wrap:anywhere]">
                  {[ownThreadText(s, project, t), isolated].filter(Boolean).join(' · ')}
                </span>
              )}
            </Fact>
          )}
          {agent && kind === 'agent' && (
            <Fact label={t('Runs on')}>
              <span className="flex items-center gap-1.5 text-muted-foreground" title={agent.label}>
                <ProviderIcon provider={agent.provider} size={13} />
                <span className="truncate">{agent.label}</span>
              </span>
            </Fact>
          )}
          {kind === 'agent' && s.message?.trim() && (
            <Fact label={t('Message for you')}>
              <span className="text-muted-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">{s.message}</span>
            </Fact>
          )}
          {kind === 'agent' && eachRun.length > 0 && (
            <Fact label={t('Each run')}>
              <span className="text-muted-foreground">{eachRun.join(' · ')}</span>
            </Fact>
          )}
          {source && (
            <Fact label={t('Started from')}>
              <Button variant="ghost" size="sm" className="-ml-2" onClick={() => ws.openTask(source.id)}>
                <MessageSquare size={13} />
                {isConversation(source) ? t('Open originating project') : t('Open originating thread')}
              </Button>
            </Fact>
          )}
          {webhook && (
            <Fact label={t('Requests')}>
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2"
                aria-expanded={requestsOpen}
                onClick={() => setRequestsOpen(!requestsOpen)}
              >
                {t('Address and requests')}
                <ChevronRight size={12} className={`transition-transform ${requestsOpen ? 'rotate-90' : ''}`} />
              </Button>
            </Fact>
          )}
        </dl>
        {webhook && requestsOpen && (
          <WebhookPanel routine={s} runs={runs} invoke={invoke} readOnly={viewOnly} onOpenRun={onOpenRun} />
        )}
      </section>
      {shownRuns.length > 0 && (
        <section aria-label={t('Recent runs')} className="routine-history flex flex-col">
          <h2 className="m-0 flex h-[26px] items-center gap-1.5 text-caption font-semibold text-(--text-3)">
            {t('Recent runs')}
            <span className="font-medium tabular-nums">{runs.length}</span>
          </h2>
          {shownRuns.map((r) => (
            <RunLine key={r.id} run={r} zone={s.timezone} onOpen={() => onOpenRun(r)} />
          ))}
          {history.more ? (
            <Button
              variant="ghost"
              size="sm"
              className="mt-1.5 -ml-2 self-start"
              disabled={history.loading}
              onClick={() => void history.loadMore().catch(() => {})}
            >
              {t('Show earlier runs')}
            </Button>
          ) : null}
        </section>
      )}
    </article>
  )
}

/** One fact of the schedule: its name in the third text colour, its value beside it. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="flex min-h-7 items-center text-caption text-(--text-3)">{label}</dt>
      <dd className="m-0 flex min-h-7 min-w-0 items-center text-control">{children}</dd>
    </>
  )
}

/** One run: its glyph and state, when it was due, what it got to, and its thread. */
function RunLine({ run: r, zone, onOpen }: { run: RoutineRun; zone: string; onOpen: () => void }) {
  useLanguage()
  const what = [
    r.step && r.status !== 'completed' ? runStepText(r.step, t) : null,
    r.error,
    r.retryAt ? `${t('Retry: ')}${shortRunTime(r.retryAt, zone, t, formatLocale())}` : null,
  ].filter(Boolean)
  const bad = runTone(r.status) === 'bad'
  return (
    <div className="routine-run flex h-8 min-w-0 items-center gap-2.5 text-control">
      <span className={`flex w-[96px] flex-none items-center gap-1.5 text-caption ${bad ? 'text-(--bad)' : ''}`}>
        <StatusGlyph status={runGlyph(r.status)} label={null} />
        <span className="truncate">{t(RUN_LABELS[r.status])}</span>
      </span>
      <span
        className="min-w-0 shrink basis-[150px] truncate text-muted-foreground tabular-nums"
        title={formatRoutineTime(r.dueAt, zone)}
      >
        {shortRunTime(r.dueAt, zone, t, formatLocale())}
      </span>
      <span className="min-w-0 flex-1 truncate text-caption text-(--text-3)" title={what.join(' · ') || undefined}>
        {what.join(' · ')}
      </span>
      {r.taskId && (
        <Button variant="ghost" size="sm" className="flex-none" onClick={onOpen}>
          {t('Open thread')}
        </Button>
      )}
    </div>
  )
}

/** Reads the host on screen's routines, again whenever its background work changes. */
function OwnRoutines({ onData }: { onData: (host: string, data: HostRoutines) => void }) {
  const { id } = useHost()
  const { routines, runs, failover, reload, loading } = useRoutines()
  useEffect(() => {
    onData(id, { routines, runs, failover, known: !loading, readAt: null, reload })
  }, [id, routines, runs, failover, loading, reload, onData])
  return null
}

/** What this device last read of a host's routines, so they still list while it is offline. */
const LAST_ROUTINES = 'last-routines'
function lastRoutines(host: string): { routines: Routine[]; runs: RoutineRun[]; at?: number } | null {
  try {
    const saved = JSON.parse(storeForHost(host)?.getItem(LAST_ROUTINES) ?? 'null')
    return saved && Array.isArray(saved.routines) && Array.isArray(saved.runs) ? saved : null
  } catch {
    return null
  }
}

/**
 * Another host's routines, read from that host every half minute. While it is offline the list shows what was last
 * read, and nothing on it can be run or changed until it is back.
 */
function OtherHostRoutines({
  offline,
  onData,
}: {
  offline: boolean
  onData: (host: string, data: HostRoutines) => void
}) {
  const { invoke, id: host } = useHost()
  const [saved] = useState(() => lastRoutines(host))
  const [routines, setRoutines] = useState<Routine[]>(saved?.routines ?? [])
  const [runs, setRuns] = useState<RoutineRun[]>(saved?.runs ?? [])
  const [failover, setFailover] = useState<RoutineFailoverStatus | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [readAt, setReadAt] = useState<number | null>(saved?.at ?? null)
  const reload = useCallback(
    () =>
      Promise.all([invoke('routines.list'), invoke('routines.runs'), readFailover(invoke)]).then(
        ([list, history, f]) => {
          const at = Date.now()
          setRoutines(list)
          setRuns(history)
          setFailover(f)
          setLoaded(true)
          setReadAt(at)
          try {
            storeForHost(host)?.setItem(
              LAST_ROUTINES,
              JSON.stringify({ routines: list, runs: history.slice(0, 200), at }),
            )
          } catch {
            // Storage full: the list still shows for this session.
          }
        },
      ),
    [invoke, host],
  )
  useEffect(() => {
    if (offline) return
    void reload().catch(() => {})
    const timer = setInterval(() => void reload().catch(() => {}), 30_000)
    return () => clearInterval(timer)
  }, [reload, offline])
  // An offline host counts what was last read; the section says it is empty only when every host has nothing.
  const known = loaded || offline
  useEffect(() => {
    if (offline) return
    return onRoutineChanges(
      (channel, listener) => onHostEvent(host, channel, listener),
      () => void reload().catch(() => {}),
    )
  }, [host, offline, reload])
  useEffect(() => {
    onData(host, { routines, runs, failover, known, readAt, reload })
  }, [host, routines, runs, failover, known, readAt, reload, onData])
  return null
}

/** What a routine is for, as examples, on a page with none yet. */
const ROUTINE_IDEAS = [
  'Every weekday at 9:00, summarize new issues and pull requests',
  'Every night, run the tests and fix what broke',
  'Every Friday, update dependencies and open a pull request',
]

/** No routine on any host: what routines are for, a few ideas, and the way to make the first one. */
function RoutineEmpty({ viewOnly, onCreate }: { viewOnly: boolean; onCreate: () => void }) {
  return (
    <Empty className={cn('routines-empty', PAGE_EMPTY_CLASS)}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CalendarClock />
        </EmptyMedia>
        <EmptyTitle>{t('Let an agent handle it later')}</EmptyTitle>
        <EmptyDescription>
          {t(
            'Schedule a task once or at regular intervals. It runs on its host in the background, and you get the thread when it is done.',
          )}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="max-w-[420px] gap-4">
        <ul className="m-0 flex w-full list-none flex-col gap-1.5 p-0 text-left text-control text-muted-foreground">
          {ROUTINE_IDEAS.map((idea) => (
            <li key={idea} className="flex items-start gap-2">
              <CalendarClock size={14} className="mt-[3px] flex-none text-muted-foreground" aria-hidden="true" />
              {t(idea)}
            </li>
          ))}
        </ul>
        <Button
          variant="default"
          disabled={viewOnly}
          title={viewOnly ? t(VIEW_ONLY_WRITE_NOTICE) : undefined}
          onClick={onCreate}
        >
          <Plus size={14} />
          {t('Create your first routine')}
        </Button>
      </EmptyContent>
    </Empty>
  )
}

/** Runs a routine's history shows at a time. */
const RUN_PAGE = 10

/**
 * Routines other hosts run that this host keeps a copy of, to take over while their host is offline. They are listed,
 * not opened: the routine itself lives on its host.
 */
function StandbyCopies({ copies }: { copies: RoutineCopy[] }) {
  useLanguage()
  return (
    <RowSection title={t('Standing by')} count={copies.length}>
      {copies.map((copy) => (
        <Row
          key={copy.id}
          lead={<ArrowRightLeft size={15} />}
          title={<span className="text-(--text-3)">{copy.name}</span>}
          lines={2}
          reason={
            copy.error ? (
              <span className="text-(--bad)">{copy.error}</span>
            ) : (
              t('Runs on {0} · last reached {1}', { 0: copy.hostName, 1: timeAgo(copy.lastReachedAt) })
            )
          }
          tooltip={copy.error ?? undefined}
        />
      ))}
    </RowSection>
  )
}

/** A thread a new routine sends into, as the thread menu's Schedule a message… opens it. */
export interface RoutineThread {
  id: string
  title: string
  projectId: string
  workspaceId: string | null
}

export function RoutineEditor({
  routine,
  thread,
  templatesOpen,
  onTemplatesOpen,
  onClose,
  onSaved,
}: {
  routine?: Routine
  thread?: RoutineThread
  templatesOpen: boolean
  onTemplatesOpen: (open: boolean) => void
  onClose: () => void
  onSaved: () => void
}) {
  useLanguage()
  const here = useHost()
  const computers = useComputers()
  const hosts = (computers?.computers ?? []).filter(
    (computer) => computer.id === here.id || computer.status === 'connected',
  )
  const [runsOn, setRunsOn] = useState(here.id)
  const [moved, setMoved] = useState<string | null>(null)
  const current = useWorkspace()
  const ws = useWorkspacesOf([runsOn])[0] ?? current,
    { initialSettings } = useModelSets()
  const invoke = invokerFor(runsOn)
  const [input, setInput] = useState<RoutineInput>(() => {
    if (routine) return routine
    if (thread) return threadRoutineInput(initialSettings, systemTimezone(), thread)
    return defaultRoutineInput(
      initialSettings,
      systemTimezone(),
      ws.ui.activeTaskId ? (ws.projectOf(ws.ui.activeTaskId)?.id ?? null) : null,
    )
  })
  // The form's first choice. Both kinds keep what was typed; only the chosen one is saved.
  const [kind, setKind] = useState<RoutineKind>(() => (routine ? routineKind(routine) : 'agent'))
  const carried = useRef<Carried | null>(null)
  const chooseKind = (next: RoutineKind) => {
    const switched = switchKind(input, next, carried.current)
    carried.current = switched.carried
    setInput(switched.input)
    setKind(next)
  }
  const saved = inputForKind(input, kind)
  // Runs sent into a thread use its agent, settings, project and checkout, so those choices step aside.
  const [existing, setExisting] = useState(() => !!input.targetTaskId)
  const destination = routineDestination(
    input,
    ws.tasks.find((task) => task.id === input.targetTaskId),
  )
  // What a thread of its own had, so switching there and back loses nothing.
  const ownThread = useRef<Partial<RoutineInput>>({})
  const setWhere = (next: boolean) => {
    setExisting(next)
    setInput((i) => {
      if (next) {
        const { projectId, workspaceId, readOnly, thread, deliver } = i
        ownThread.current = { projectId, workspaceId, readOnly, thread, deliver }
        return i
      }
      return { ...i, ...ownThread.current, targetTaskId: null }
    })
  }
  const [previewLoading, setPreviewLoading] = useState(true)
  const [preview, setPreview] = useState<number[]>([]),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false)
  // A changed rule keeps the runs it last listed while the new ones are read; only the first read shows a placeholder.
  const previewLoad = useLoadState({ hasData: preview.length > 0, loading: previewLoading })
  const [onceLocal, setOnceLocal] = useState(() => onceLocalValue(routine?.rule, input.timezone))
  useEffect(() => {
    let disposed = false
    setPreviewLoading(true)
    const timer = setTimeout(() => {
      void invoke('routines.preview', input.rule, input.timezone).then(
        (dates) => {
          if (!disposed) {
            setPreview(dates)
            setPreviewLoading(false)
            setError(null)
          }
        },
        (e) => {
          if (!disposed) {
            setPreview([])
            setPreviewLoading(false)
            setError(errorText(e))
          }
        },
      )
    }, 200)
    return () => {
      disposed = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [input.rule, input.timezone] by design; the values it reads beyond these are current as of that run
  }, [input.rule, input.timezone])
  const rule = input.rule
  const setRule = (rule: RoutineRule) => setInput((i) => ({ ...i, rule }))
  const untimed = untimedRule(rule)
  const triggerStates = useTriggerStates(runsOn)
  // Changing a repeating reminder's times asks whether it is only the next one; null while not asking.
  const [asking, setAsking] = useState(false)
  // The project's GitHub repositories decide whether the new issue and pull request triggers can find anything.
  const [githubRepos, setGithubRepos] = useState<{ projectId: string; slugs: string[] } | null>(null)
  useEffect(() => {
    if (input.projectId === NO_PROJECT) return
    let disposed = false
    const projectId = input.projectId
    void invokerFor(runsOn)('routines.projectGithubRepos', projectId).then(
      (repos) => {
        if (!disposed) setGithubRepos({ projectId, slugs: repos.map((repo) => repo.slug) })
      },
      () => {
        if (!disposed) setGithubRepos({ projectId, slugs: [] })
      },
    )
    return () => {
      disposed = true
    }
  }, [input.projectId, runsOn])
  const repoSlugs =
    input.projectId === NO_PROJECT ? [] : githubRepos?.projectId === input.projectId ? githubRepos.slugs : null
  // The linked hosts the routine can stand by on, read from the host it runs on.
  const [failover, setFailover] = useState<RoutineFailoverStatus | null>(null)
  useEffect(() => {
    let disposed = false
    void readFailover(invokerFor(runsOn)).then((status) => {
      if (!disposed) setFailover(status)
    })
    return () => {
      disposed = true
    }
  }, [runsOn])
  const standbyChoices = (failover?.links ?? []).flatMap((link) =>
    link.hostId ? [{ value: link.hostId, label: link.name }] : [],
  )
  const setStandby = (value: string) =>
    setInput(({ standbyHostId: _standby, ...rest }) =>
      value === 'auto' ? rest : { ...rest, standbyHostId: value === 'none' ? null : value },
    )
  const { starts, connected } = useRoutineStarts(runsOn)
  // The template in the form, with what was there before it, so it can be undone or swapped for another.
  const [applied, setApplied] = useState<AppliedStart | null>(null)
  // A template waiting for the person to agree to replace the task they wrote.
  const [replacing, setReplacing] = useState<RoutineStart | null>(null)
  // The fields just filled, marked for a moment so the change is seen where it happened.
  const [flash, setFlash] = useState<FilledField[]>([])
  useEffect(() => {
    if (!flash.length) return
    const timer = setTimeout(() => setFlash([]), 1600)
    return () => clearTimeout(timer)
  }, [flash])
  const filled = (field: FilledField) => (flash.includes(field) ? 'filled-by-template' : '')
  const undo = () => {
    if (!applied) return
    setInput(undoStart(input, applied))
    setApplied(null)
    setFlash([])
  }
  const apply = (start: RoutineStart) => {
    // Ramu's own names are translated; the task stays as written, since the agent reads it.
    const next = applyStart(input, { ...start, name: startLabel({ ...start, label: start.name }) }, applied)
    setInput(next.input)
    setApplied(next.applied)
    setFlash(filledFields(next.input, next.applied))
    setReplacing(null)
  }
  const pickTemplate = (start: RoutineStart | null) => {
    if (!start) undo()
    else if (replacesTyped(input, start, applied)) setReplacing(start)
    else apply(start)
  }
  // Switching between the two halves of When keeps what each half had.
  const lastRule = useRef<Partial<Record<WhenKind, RoutineRule>>>({})
  const setWhen = (kind: WhenKind) => {
    lastRule.current[whenKind(rule)] = rule
    setRule(
      lastRule.current[kind] ??
        (kind === 'event' ? eventRule('connector:issue-assigned') : { kind: 'daily', time: '09:00' }),
    )
  }
  const problem = saveProblem({
    kind,
    previewLoading,
    preview,
    prompt: saved.prompt,
    message: saved.message,
    steps: saved.steps,
    deliver: saved.deliver,
    untimed,
    destination:
      kind === 'agent' && existing
        ? {
            taskId: input.targetTaskId ?? null,
            lost: destinationLost(destination) ? destinationNote(destination) : null,
          }
        : undefined,
  })
  const blockedByRepo =
    (rule.kind === 'forge' && !repoSlugs?.length) || (rule.kind === 'checks' && input.projectId === NO_PROJECT)
  // What is missing is said once the person asks to save, not while they are still writing.
  const [attempted, setAttempted] = useState(false)
  const form = useRef<HTMLFieldSetElement>(null)
  const submit = () => {
    if (busy) return
    if (problem || blockedByRepo) {
      setAttempted(true)
      if (problem?.field === 'prompt' || problem?.field === 'message')
        form.current
          ?.querySelector<HTMLElement>(`textarea[data-${problem.field === 'prompt' ? 'task' : 'message'}]`)
          ?.focus()
      return
    }
    void save()
  }
  const problemAt = (field: SaveProblem['field']) =>
    attempted && problem?.field === field && problem.message ? (
      <p className="routine-wide col-span-full m-0 text-caption text-bad" role="alert">
        {t(problem.message)}
      </p>
    ) : null
  const save = async (scope: 'ask' | 'next' | 'all' = 'ask') => {
    if (scope === 'ask' && runsOn === here.id && asksWhichTimes(routine, saved)) {
      setAsking(true)
      return
    }
    setAsking(false)
    setBusy(true)
    setError(null)
    try {
      if (scope === 'next' && routine && preview[0] !== undefined) {
        // Only the next time moves; everything else edited is kept, on the times it had.
        await invoke('routines.save', { ...saved, name: routineNameFor(saved), rule: routine.rule }, routine.id)
        await invoke('routines.moveNext', routine.id, preview[0])
        onSaved()
        return
      }
      // A routine moving to another host is created there first; the old one goes only after the person confirms.
      const created = await invoke(
        'routines.save',
        { ...saved, name: routineNameFor(saved) },
        runsOn === here.id ? routine?.id : undefined,
      )
      if (routine && runsOn !== here.id && created) setMoved(runsOn)
      else onSaved()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="routine-editor p-5 [border:1px_solid_var(--line)] rounded-(--radius-m) mb-4 bg-fill">
      <div className="routine-card-title [&_h2]:text-large [&_h2]:font-semibold [&_h2]:m-0 flex items-center gap-2">
        <h2>{routine ? t('Edit routine') : t('New routine')}</h2>
        <span className="grow flex-1 min-w-0 text-left" />
        <Button
          variant="ghost"
          size="icon-sm"
          className="ghost bg-transparent border-transparent hover:bg-hover aria-expanded:bg-hover icon flex-none justify-center"
          aria-label={t('Close routine editor')}
          onClick={onClose}
          disabled={busy}
        >
          <X size={15} />
        </Button>
      </div>
      <fieldset
        ref={form}
        disabled={busy}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
          event.preventDefault()
          submit()
        }}
        className="routine-form [&_label]:flex [&_label]:flex-col [&_label]:gap-[7px] [&_label]:text-caption [&_input]:w-full [&_input]:p-[9px_10px] [&_input]:rounded-(--radius-s) [&_input]:[border:1px_solid_transparent] [&_input]:[background:var(--field)] [&_input]:text-inherit [&_input]:[font:inherit] [&_select]:w-full [&_select]:p-[9px_10px] [&_select]:rounded-(--radius-s) [&_select]:[border:1px_solid_transparent] [&_select]:[background:var(--field)] [&_select]:text-inherit [&_select]:[font:inherit] [&_textarea]:w-full [&_textarea]:p-[9px_10px] [&_textarea]:rounded-(--radius-s) [&_textarea]:[border:1px_solid_transparent] [&_textarea]:[background:var(--field)] [&_textarea]:text-inherit [&_textarea]:[font:inherit] [&_textarea]:resize-y [&_textarea]:leading-[1.5] [&_[data-slot='select-trigger']]:p-[9px_10px] [&_[data-slot='select-trigger']]:[background:var(--field)] [&_[data-slot='select-trigger']]:h-auto [border:0] p-0 mt-4 grid gap-4 min-w-0 grid-cols-1 @[480px]/detail:grid-cols-2 [&_>_*]:min-w-0 [&_>_:is(.routine-wide,_.routine-form-row,_.routine-weekdays,_.routine-preview,_p,_.error,_.routine-form-actions)]:col-span-full"
      >
        {moved && routine && (
          <div className="routine-wide col-span-full flex flex-wrap items-center gap-2 text-caption" role="status">
            {t('Saved on {0}. Remove it from {1}?', {
              0: hosts.find((computer) => computer.id === moved)?.name ?? '',
              1: hosts.find((computer) => computer.id === here.id)?.name ?? '',
            })}
            <Button
              size="xs"
              type="button"
              onClick={() =>
                void here.invoke('routines.delete', routine.id).then(onSaved, (e) => setError(errorText(e)))
              }
            >
              {t('Remove')}
            </Button>
            <Button size="xs" variant="ghost" type="button" onClick={onSaved}>
              {t('Keep both')}
            </Button>
          </div>
        )}
        <div className="routine-wide col-span-full" role="group" aria-label={t('What it does')}>
          <SegmentedControl
            className="grid w-full grid-cols-2"
            aria-label={t('What it does')}
            value={[kind]}
            onValueChange={(values) => values[0] && chooseKind(values[0] as RoutineKind)}
          >
            {KIND_CHOICES.map((choice) => (
              <SegmentedItem
                key={choice.value}
                value={choice.value}
                className="h-auto min-w-0 flex-col items-start justify-start gap-0.5 py-2 text-left whitespace-normal"
              >
                <span>{t(choice.label)}</span>
                <span className="text-caption font-normal text-muted-foreground">{t(choice.hint)}</span>
              </SegmentedItem>
            ))}
          </SegmentedControl>
        </div>
        {hosts.length > 1 && (
          <label className="routine-wide col-span-full">
            {t('Runs on')}
            <Dropdown
              label={t('Runs on')}
              value={runsOn}
              onChange={(id) => {
                setRunsOn(id)
                // Projects and threads are per host; the new host checks the model when the routine is saved.
                ownThread.current = {}
                setInput((current) => ({ ...current, projectId: NO_PROJECT, workspaceId: null, targetTaskId: null }))
              }}
              options={hosts.map((computer) => ({ value: computer.id, label: computer.name }))}
            />
          </label>
        )}
        {kind === 'agent' ? (
          <>
            {!routine && !existing && (
              <>
                <TemplatePicker
                  starts={starts}
                  states={triggerStates}
                  connected={connected}
                  selected={applied?.id ?? null}
                  open={templatesOpen}
                  disabled={busy}
                  onOpenChange={onTemplatesOpen}
                  onPick={pickTemplate}
                />
                {applied && filledFields(input, applied).length > 0 && (
                  <div className="routine-wide col-span-full flex items-center gap-1.5 text-caption" role="status">
                    <span className="text-muted-foreground">{t('Template applied')} ·</span>
                    <Button size="xs" variant="link" type="button" onClick={undo}>
                      {t('Undo')}
                    </Button>
                  </div>
                )}
              </>
            )}
            <label className={cn('routine-wide col-span-full', filled('prompt'))}>
              {t('What should the agent do?')}
              <Textarea
                data-task=""
                rows={3}
                maxLength={100000}
                value={input.prompt}
                placeholder={t('Review unfinished work and identify the next useful action.')}
                onChange={(e) => setInput({ ...input, prompt: e.target.value })}
              />
            </label>
            {problemAt('prompt')}
            <div className="routine-wide col-span-full flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="text-caption">{t('Where it runs')}</span>
                <SegmentedControl
                  className="max-w-full"
                  aria-label={t('Where it runs')}
                  value={[existing ? 'existing' : 'new']}
                  onValueChange={(values) => values[0] && setWhere(values[0] === 'existing')}
                >
                  <SegmentedItem value="new" className="h-auto min-w-0 shrink whitespace-normal">
                    {t('New thread')}
                  </SegmentedItem>
                  <SegmentedItem value="existing" className="h-auto min-w-0 shrink whitespace-normal">
                    {t('Existing project or thread')}
                  </SegmentedItem>
                </SegmentedControl>
              </div>
              {existing ? (
                <DestinationField
                  ws={ws}
                  routine={input}
                  value={input.targetTaskId ?? ''}
                  onPick={(task) => setInput((i) => withDestination(i, task))}
                />
              ) : (
                <div className="routine-form-row grid min-w-0 gap-4 @[480px]/detail:grid-cols-2">
                  <label>
                    {t('Repository')}
                    <Dropdown
                      label={t('Repository')}
                      value={input.projectId}
                      onChange={(projectId) => setInput({ ...input, projectId, workspaceId: null })}
                      options={[
                        { value: NO_PROJECT, label: t('No repository') },
                        ...ws.projects.map((p) => ({ value: p.id, label: p.name })),
                      ]}
                    />
                  </label>
                  {input.projectId !== NO_PROJECT && (
                    <label>
                      {t('Checkout')}
                      <Dropdown
                        label={t('Checkout')}
                        value={input.workspaceId ?? ''}
                        onChange={(workspaceId) => setInput({ ...input, workspaceId: workspaceId || null })}
                        options={[
                          { value: '', label: t('Current checkout') },
                          ...ws.workspaces
                            .filter((w) => w.projectId === input.projectId)
                            .map((w) => ({ value: w.id, label: w.branch ? `${w.name} · ${w.branch}` : w.name })),
                        ]}
                      />
                    </label>
                  )}
                </div>
              )}
              {problemAt('destination')}
            </div>
            {!existing && (
              <div className="routine-wide col-span-full">
                <AgentControls
                  settings={input.settings}
                  onChange={(settings) => setInput({ ...input, settings })}
                  disabled={busy}
                  showLogin={false}
                  trailing={
                    <LoginPicker
                      label={t('Login')}
                      provider={input.settings.provider}
                      model={input.settings.model}
                      accountId={input.settings.accountId}
                      disabled={busy}
                      onChange={(accountId) => {
                        const { accountId: _old, ...settings } = input.settings
                        setInput({ ...input, settings: accountId ? { ...settings, accountId } : settings })
                      }}
                      className="w-[230px]"
                    />
                  }
                />
              </div>
            )}
            <label className="routine-wide col-span-full">
              {t('Also send me a message (optional)')}
              <Textarea
                data-message=""
                rows={2}
                maxLength={4000}
                value={input.message ?? ''}
                placeholder={t('Sent as written at each time, beside what the agent does.')}
                onChange={(e) => setInput({ ...input, message: e.target.value })}
              />
            </label>
          </>
        ) : (
          <>
            <label className="routine-wide col-span-full">
              {t('Message')}
              <Textarea
                data-message=""
                rows={3}
                maxLength={4000}
                value={input.message ?? ''}
                placeholder={t('Drink some water.')}
                onChange={(e) => setInput({ ...input, message: e.target.value })}
              />
            </label>
            {problemAt('message')}
            <DeliveryField
              hostId={runsOn}
              value={input.deliver}
              onChange={(deliver) =>
                setInput(({ deliver: _old, ...rest }) => ({ ...rest, ...(deliver ? { deliver } : {}) }))
              }
            />
          </>
        )}
        <div
          className={cn('routine-wide col-span-full grid min-w-0 gap-3 @[480px]/detail:grid-cols-2', filled('rule'))}
          role="group"
          aria-label={t('When')}
        >
          <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="text-caption">{t('When')}</span>
            <SegmentedControl
              className="max-w-full"
              aria-label={t('When')}
              value={[whenKind(rule)]}
              onValueChange={(values) => values[0] && setWhen(values[0] as WhenKind)}
            >
              <SegmentedItem value="schedule" className="h-auto min-w-0 shrink whitespace-normal">
                {t('On a schedule')}
              </SegmentedItem>
              <SegmentedItem value="event" className="h-auto min-w-0 shrink whitespace-normal">
                {t('When something happens')}
              </SegmentedItem>
            </SegmentedControl>
          </div>
          {whenKind(rule) === 'schedule' ? (
            <label>
              {t('Frequency')}
              <Dropdown
                label={t('Frequency')}
                value={rule.kind}
                onChange={(kind) => {
                  if (kind !== 'timing' && kind !== rule.kind)
                    setRule(ruleForKind(kind as RoutineRule['kind'], onceLocal, input.timezone))
                }}
                options={scheduleChoices(rule).map((choice) => ({ ...choice, label: t(choice.label) }))}
              />
            </label>
          ) : (
            <label className="col-span-full">
              {t('Event')}
              <Dropdown
                label={t('Event')}
                value={eventValue(rule)}
                onChange={(value) => value !== eventValue(rule) && setRule(eventRule(value))}
                options={eventChoices(repoSlugs === null || repoSlugs.length > 0).map((choice) => ({
                  ...choice,
                  label: t(choice.label),
                }))}
              />
            </label>
          )}
          {rule.kind === 'once' && (
            <label>
              {t('Run at')}
              <Input
                type="datetime-local"
                value={onceLocal}
                onChange={(e) => {
                  setOnceLocal(e.target.value)
                  setRule({ kind: 'once', at: onceIso(e.target.value, input.timezone) })
                }}
              />
            </label>
          )}
          {'time' in rule && (
            <label>
              {t('Time')}
              <Input type="time" value={rule.time} onChange={(e) => setRule({ ...rule, time: e.target.value })} />
            </label>
          )}
          {rule.kind === 'weekly' && (
            <div
              className="routine-weekdays [&_label]:flex-row [&_label]:items-center [&_input]:w-auto col-span-full flex flex-wrap gap-x-3 gap-y-2"
              aria-label={t('Days of the week')}
            >
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => (
                <label key={day}>
                  <Checkbox
                    checked={rule.weekdays.includes(i + 1)}
                    onCheckedChange={(checked) =>
                      setRule({ ...rule, weekdays: setWeekday(rule.weekdays, i + 1, checked === true) })
                    }
                  />
                  {day}
                </label>
              ))}
            </div>
          )}
          {rule.kind === 'monthly' && (
            <label>
              {t('Day of month')}
              <Input
                type="number"
                min={1}
                max={31}
                value={rule.day}
                onChange={(e) => setRule({ ...rule, day: Number(e.target.value) })}
              />
              <span className="muted text-muted-foreground small text-caption">
                {t('Months without this day are skipped.')}
              </span>
            </label>
          )}
          {rule.kind === 'webhook' && <WebhookFields rule={rule} onRule={setRule} />}
          {rule.kind === 'forge' && (
            <ForgeTriggerFields key={rule.event} rule={rule} onRule={setRule} repos={repoSlugs} />
          )}
          {rule.kind === 'checks' && input.projectId !== NO_PROJECT && (
            <CheckTriggerFields
              hostId={runsOn}
              projectId={input.projectId}
              rule={rule}
              onRule={setRule}
              status={routine?.rule.kind === 'checks' ? routine.checkStatus : undefined}
            />
          )}
          {rule.kind === 'checks' && input.projectId === NO_PROJECT && (
            <p className="routine-wide col-span-full m-0 small text-caption text-bad" role="alert">
              {t('Choose a repository on GitHub, GitLab, Bitbucket or Azure DevOps.')}
            </p>
          )}
          {rule.kind === 'connector' && (
            <ConnectorFields hostId={runsOn} rule={rule} states={triggerStates} onRule={setRule} />
          )}
          {input.message?.trim() && (
            <ReminderTiming rule={rule} timezone={input.timezone} firstTime={preview[0] ?? null} onRule={setRule} />
          )}
          {rule.kind === 'interval' && (
            <label>
              {t('Every how many minutes?')}
              <Input
                type="number"
                min={5}
                value={rule.minutes}
                onChange={(e) => setRule({ ...rule, minutes: Number(e.target.value) })}
              />
            </label>
          )}
          {kind === 'message' && whenKind(rule) === 'event' && (
            <label>
              {t('Repository')}
              <Dropdown
                label={t('Repository')}
                value={input.projectId}
                onChange={(projectId) => setInput({ ...input, projectId, workspaceId: null })}
                options={[
                  { value: NO_PROJECT, label: t('No repository') },
                  ...ws.projects.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
            </label>
          )}
          {problemAt('when')}
        </div>
        {problemAt('steps')}
        <Collapsible
          className="routine-wide col-span-full mt-3"
          defaultOpen={!!(routine?.steps?.length || routine?.readOnly || routine?.thread === 'new')}
        >
          <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group/options" />}>
            {t('More options')}
            <ChevronDown size={14} className="transition-transform group-data-[panel-open]/options:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent keepMounted className="pt-2">
            <div className="grid min-w-0 gap-4 @[480px]/detail:grid-cols-2 [&_>_*]:min-w-0 [&_>_.routine-wide]:col-span-full">
              <label className={cn('routine-wide col-span-full', filled('name'))}>
                {t('Name')}
                <Input
                  value={input.name}
                  maxLength={200}
                  placeholder={
                    kind === 'agent'
                      ? t('Optional: named from the task if empty')
                      : t('Optional: named from the message if empty')
                  }
                  onChange={(e) => setInput({ ...input, name: e.target.value })}
                />
              </label>
              {kind === 'agent' && (
                <RoutineStepsEditor steps={input.steps ?? []} onChange={(steps) => setInput({ ...input, steps })} />
              )}
              {!untimed && (
                <label className="routine-wide col-span-full">
                  {t('If the host is asleep or the service is stopped')}
                  <Dropdown
                    label={t('Missed runs')}
                    value={input.missedPolicy}
                    onChange={(missedPolicy) => setInput({ ...input, missedPolicy: missedPolicy as 'latest' | 'skip' })}
                    options={[
                      { value: 'latest', label: t('Run the latest missed occurrence once') },
                      { value: 'skip', label: t('Skip missed occurrences') },
                    ]}
                  />
                </label>
              )}
              {rule.kind !== 'webhook' && standbyChoices.length > 0 && (
                <label className="routine-wide col-span-full">
                  {t('Standby host')}
                  <Dropdown
                    label={t('Standby host')}
                    value={input.standbyHostId === undefined ? 'auto' : (input.standbyHostId ?? 'none')}
                    onChange={setStandby}
                    options={[
                      { value: 'auto', label: t('Automatic') },
                      { value: 'none', label: t('None') },
                      ...standbyChoices,
                    ]}
                  />
                  <span className="muted text-muted-foreground small text-caption">
                    {t(
                      'Keeps a copy and runs this routine while its host is offline, with its own sign-ins. Automatic picks a linked host that keeps working while you are away.',
                    )}
                  </span>
                </label>
              )}
              {kind === 'agent' && (
                <RoutineScope
                  input={input}
                  hostId={runsOn}
                  routineId={runsOn === here.id ? routine?.id : undefined}
                  sendsIntoThread={existing}
                  onChange={setInput}
                />
              )}
            </div>
          </CollapsibleContent>
        </Collapsible>
        {!untimed && (
          <div className="routine-preview grid gap-[7px] [background:var(--field)] rounded-(--radius-s) p-3">
            <strong className="small text-caption">{t('Upcoming runs')}</strong>
            {preview.map((at) => (
              <div className="muted text-muted-foreground small text-caption" key={at}>
                {formatRoutineTime(at, input.timezone)}
              </div>
            ))}
            {previewLoad.state === 'first-load' && <LoadingLine />}
            {previewLoad.state === 'empty' && (
              <div className="muted text-muted-foreground small text-caption">{t('Choose a valid future time.')}</div>
            )}
          </div>
        )}
        <p className="muted text-muted-foreground small text-caption">
          {t('New routines use your system timezone. Saved routines keep their original timezone.')}
        </p>
        <div className="routine-form-actions sticky bottom-0 z-10 -mx-5 -mb-5 flex flex-col gap-2 rounded-b-(--radius-m) border-t border-(--line) bg-(--surface) px-5 py-3">
          {error && (
            <div className="error text-bad small text-caption" role="alert">
              {error}
            </div>
          )}
          <p className="m-0 text-caption text-muted-foreground" role="status">
            {t(KIND_FACTS[kind])}
          </p>
          {asking ? (
            <div
              className="flex flex-wrap items-center justify-end gap-2 text-caption"
              role="group"
              aria-label={t('Change which times?')}
            >
              <span className="min-w-0 flex-1">{t('Change which times?')}</span>
              <Button size="sm" variant="secondary" type="button" onClick={() => void save('next')}>
                {t('Just the next one')}
              </Button>
              <Button size="sm" type="button" onClick={() => void save('all')}>
                {t('All from now')}
              </Button>
            </div>
          ) : (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose} type="button">
                {t('Cancel')}
              </Button>
              <Button variant="default" type="button" disabled={busy || problem?.message === ''} onClick={submit}>
                {busy ? t('Saving…') : routine ? t('Save routine') : t('Create routine')}
              </Button>
            </div>
          )}
        </div>
        {replacing && (
          <Dialog
            title={t('Replace what you wrote?')}
            confirmLabel={t('Replace')}
            onConfirm={() => apply(replacing)}
            onCancel={() => setReplacing(null)}
          >
            <p>
              {t('{0} fills the task with its own text. You can undo it afterwards.', { 0: startLabel(replacing) })}
            </p>
          </Dialog>
        )}
      </fieldset>
    </section>
  )
}
export function RoutineChatCard({ routine, taskId }: { routine: Routine; taskId: string | undefined }) {
  useLanguage()
  const ws = useWorkspace()
  // Beside the conversation when it has a panel, so reading a routine does not leave it.
  const open = () => (taskId ? openRoutineBeside(ws, taskId, routine.id) : showRoutine(ws, routine.id))
  return (
    <TranscriptRow
      label={routine.name}
      icon={<CalendarClock />}
      card
      state={routine.state === 'paused' ? { text: t('Paused'), tone: 'muted' } : undefined}
      title={routine.name}
      meta={[
        t('Routine'),
        isWait(routine)
          ? waitLabel(routine, t, formatLocale())
          : formatRoutineTime(routine.nextRunAt, routine.timezone),
      ]}
      ongoing={routine.state !== 'paused'}
      onPress={open}
      memoryKey={`routine:${routine.id}`}
    >
      <div className="flex min-w-0 flex-col gap-0.5 text-caption text-muted-foreground">
        <span>
          {routine.rule.kind === 'webhook'
            ? t('When a request arrives')
            : routine.rule.kind === 'forge' || routine.rule.kind === 'checks'
              ? describeRule(routine.rule, t, String)
              : `${routine.rule.kind === 'once' ? t('Runs once') : t(routine.rule.kind)} · ${routine.timezone}`}
        </span>
        <span>{t(KIND_TAGS[routineKind(routine)])}</span>
        {routine.destination?.title && (
          <span className="truncate">
            {t(routine.destination.kind === 'chat' ? 'Runs in project {0}' : 'Runs in thread {0}', {
              0: routine.destination.title,
            })}
          </span>
        )}
      </div>
    </TranscriptRow>
  )
}
