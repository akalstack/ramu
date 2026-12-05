import { showRoutine } from './routineLinks'
import { PRIMARY_ACTION_CLASS } from '@/components/button-classes'
import { ContentSkeleton } from '@/components/content-skeleton'
import { errorText } from '../lib/errors'
import { t, useLanguage, formatLocale } from '../i18n'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { systemTimezone } from '@ramu/shared/workspace/timezone'
import { Badge } from '@/components/ui/badge'
import { Dropdown, Menu, timeAgo } from '../Menu'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/desktop-button'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import {
  ArrowRightLeft,
  CalendarClock,
  ChevronRight,
  Clock,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  Webhook,
  X,
  Zap,
} from '@/icons'
import { StateDot, WorkingDot } from '../sidebar/projects/TaskStateIcon'
import { runTone } from '@ramu/shared/routineRuns'
import { runStepText } from '@ramu/shared/routineSteps'
import { RoutineStepsEditor } from './RoutineSteps'
import { WebhookFields, WebhookPanel } from './WebhookTrigger'
import { WEBHOOK_PRESETS } from '@ramu/shared/webhooks'
import { useCallback, useEffect, useState } from 'react'
import { DateTime, Info } from 'luxon'
import {
  NO_PROJECT,
  type Routine,
  type RoutineInput,
  type RoutineRule,
  type RoutineRun,
  type RoutineFailoverStatus,
} from '@ramu/shared/types'
import { AgentControls } from '../chat/AgentControls'
import { useModelSets } from '../models/ModelSets'
import { useHostRuntime, useWorkspace, useWorkspacesOf } from '../workspace/workspace'
import { HostProvider, useHost } from '../workspace/HostProvider'
import { useComputers } from '../workspace/computers'
import { invokerFor } from '../ipc'
import { storeForHost } from '../hostStorage'
import { useCursorPages } from '../lib/useCursorPages'
import { useViewOnly } from '../composer/useViewOnly'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { notifyError } from '../chat/Notifications'
import {
  byNextRun,
  describeRule,
  canSaveRoutine,
  defaultRoutineInput,
  threadRoutineInput,
  onceIso,
  onceLocalValue,
  ruleForKind,
  setWeekday,
  triggerChoices,
  triggerValue,
} from './routineForm'
import { ForgeTriggerFields } from './ForgeTriggerFields'
import { ConnectorFields, ReminderTiming, RoutineScope, TriggerPresets, useTriggerStates } from './RoutineOptions'
import { applyPreset, asksWhichTimes, connectorRule, filterRoutines, untimedRule } from '@ramu/shared/routineTriggers'
import { BrandIcon } from '@/components/brand-icon'
import { FORGE_STARTERS, forgeRule } from '@ramu/shared/forgeTriggers'
import type { ConnectorEvent, ForgeEvent } from '@ramu/shared/types'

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
    const off = on('background:changed', () => {
      void reload().catch(() => {})
    })
    return off
  }, [reload, on])
  return { routines, runs, failover, reload, loading }
}
/** Where a host's routines fail over to; null when it could not be read. */
const readFailover = (invoke: ReturnType<typeof useHost>['invoke']) => invoke('routines.failover').catch(() => null)
export function RoutinesPage({
  createRequested = false,
  onCreateHandled,
}: {
  createRequested?: boolean
  onCreateHandled?: () => void
}) {
  useLanguage()
  const ws = useWorkspace(),
    { routines, runs, failover, reload, loading } = useRoutines()
  const viewOnly = useViewOnly()
  // The sidebar's host filter applies here as it does to threads: All hosts lists every connected host's routines,
  // one host lists only its own. Each routine still lives on, and is fired by, its host.
  const own = useHost().id
  const computers = useComputers()
  const scope = computers?.scope ?? null
  const showOwn = !scope || scope === own
  // An offline host still lists its routines as last seen, as the phone does; acting on them waits for it.
  const others = (computers?.computers ?? []).filter(
    (computer) => computer.id !== own && computer.status !== 'rejected' && (!scope || computer.id === scope),
  )
  const ownName = computers?.computers.find((computer) => computer.id === own)?.name
  // Bumped after the page's editor saves, so another host's list reads its routines again at once.
  const [version, setVersion] = useState(0)
  // How many routines each other host listed, once read; the page is empty only when every host is.
  const [counts, setCounts] = useState<Record<string, number>>({})
  const counted = useCallback((host: string, count: number) => {
    setCounts((current) => (current[host] === count ? current : { ...current, [host]: count }))
  }, [])
  const othersEmpty = others.every((computer) => counts[computer.id] === 0)
  const [editing, setEditing] = useState<Routine | 'new' | RoutineThread | null>(null),
    [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'reminders'>('all')
  useEffect(() => {
    if (!createRequested) return
    setSelected(null)
    setEditing('new')
    onCreateHandled?.()
  }, [createRequested, onCreateHandled])
  useEffect(() => {
    const select = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: string; thread?: RoutineThread } | undefined>).detail
      const id = detail?.id
      setSelected(id ?? null)
      setEditing(id ? (routines.find((s) => s.id === id) ?? null) : (detail?.thread ?? 'new'))
    }
    window.addEventListener('ramu:routine', select)
    return () => window.removeEventListener('ramu:routine', select)
  }, [routines])
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      await reload()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const openRun = async (run: RoutineRun) => {
    if (!run.taskId) return
    await ws.refresh()
    ws.openTask(run.taskId)
    if (run.sessionId) ws.openView(run.taskId, { kind: 'agent', sessionId: run.sessionId })
  }
  return (
    <div className="routines-page h-full w-full overflow-auto [scrollbar-gutter:stable]">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-6 pt-5 pb-10">
        <header className="routines-heading [&_h1]:text-heading [&_h1]:font-semibold [&_h1]:tracking-[-0.01em] [&_h1]:m-[0_0_4px] [&_p]:m-0 [&_p]:text-control flex items-center justify-between gap-5 mb-6">
          <div>
            <h1>{t('Routines')}</h1>
            <p className="muted text-muted-foreground">
              {t('Agents run in the background, even when Ramu is closed.')}
            </p>
          </div>
          <Button
            variant="default"
            className={PRIMARY_ACTION_CLASS}
            disabled={viewOnly}
            title={viewOnly ? t(VIEW_ONLY_WRITE_NOTICE) : undefined}
            onClick={() => setEditing('new')}
          >
            <Plus size={14} />
            {t('New routine')}
          </Button>
        </header>
        {error && (
          <p className="error text-bad" role="alert">
            {error}
          </p>
        )}
        {editing && (
          // A new routine starts on the host in view; its Runs on still moves it.
          <HostProvider hostId={showOwn ? undefined : scope!}>
            <RoutineEditor
              key={editing === 'new' ? 'new' : editing.id}
              routine={editing === 'new' || !('rule' in editing) ? undefined : editing}
              thread={editing !== 'new' && !('rule' in editing) ? editing : undefined}
              onClose={() => setEditing(null)}
              onSaved={() => {
                setEditing(null)
                setVersion((value) => value + 1)
                void reload()
              }}
            />
          </HostProvider>
        )}
        {!editing && (
          <SegmentedControl
            size="sm"
            className="self-start"
            aria-label={t('Show')}
            value={[filter]}
            onValueChange={(values) => {
              if (values[0] === 'all' || values[0] === 'reminders') setFilter(values[0])
            }}
          >
            <SegmentedItem value="all">{t('All')}</SegmentedItem>
            <SegmentedItem value="reminders">{t('Reminders')}</SegmentedItem>
          </SegmentedControl>
        )}
        {!editing && filter === 'reminders' && showOwn && !loading && !filterRoutines(routines, filter).length && (
          <p className="m-0 text-control text-muted-foreground">
            {t('No reminders. Say "remind me…" in a chat, or give a routine a message for you.')}
          </p>
        )}
        {!editing && showOwn && others.length > 0 && routines.length > 0 && ownName && (
          <h2 className="m-0 text-control font-medium text-muted-foreground">{t('On {0}', { 0: ownName })}</h2>
        )}
        {!editing && showOwn && loading && <ContentSkeleton variant="cards" rows={3} />}
        {!editing && (!showOwn || (!loading && !routines.length)) && othersEmpty && (
          <RoutineEmpty viewOnly={viewOnly} onCreate={() => setEditing('new')} />
        )}
        {!editing && showOwn && routines.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {byNextRun(filterRoutines(routines, filter)).map((s) => (
              <RoutineCard
                key={s.id}
                routine={s}
                runs={runs.filter((r) => r.routineId === s.id)}
                failover={failover}
                selected={selected === s.id}
                busy={busy || viewOnly}
                onEdit={() => setEditing(s)}
                onAct={act}
                onOpenRun={(run) => void openRun(run)}
              />
            ))}
          </div>
        )}
        {!editing && showOwn && failover && failover.copies.length > 0 && <StandbyCopies status={failover} />}
        {!editing &&
          others.map((computer) => (
            <HostProvider key={computer.id} hostId={computer.id}>
              <HostRoutineList
                name={computer.name}
                offline={computer.status !== 'connected'}
                heading={showOwn || others.length > 1}
                version={version}
                filter={filter}
                onCount={(count) => counted(computer.id, count)}
              />
            </HostProvider>
          ))}
      </div>
    </div>
  )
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
    <Empty className="routines-empty mt-6 border border-dashed border-line">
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
        <ul className="m-0 flex w-full list-none flex-col gap-1.5 p-0 text-left text-control text-soft">
          {ROUTINE_IDEAS.map((idea) => (
            <li key={idea} className="flex items-start gap-2">
              <CalendarClock size={14} className="mt-[3px] flex-none text-muted-foreground" aria-hidden="true" />
              {t(idea)}
            </li>
          ))}
        </ul>
        <Button
          variant="default"
          className={PRIMARY_ACTION_CLASS}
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

/** What this device last read of a host's routines, so they still list while it is offline. */
const LAST_ROUTINES = 'last-routines'
function lastRoutines(host: string): { routines: Routine[]; runs: RoutineRun[] } | null {
  try {
    const saved = JSON.parse(storeForHost(host)?.getItem(LAST_ROUTINES) ?? 'null')
    return saved && Array.isArray(saved.routines) && Array.isArray(saved.runs) ? saved : null
  } catch {
    return null
  }
}

/**
 * Another host's routines, read from that host; `heading` names it when the page lists several hosts. While the host
 * is offline it shows what was last read, and nothing on it can be run or changed until it is back.
 */
function HostRoutineList({
  name,
  offline,
  heading,
  version,
  filter,
  onCount,
}: {
  name: string
  offline: boolean
  heading: boolean
  version: number
  filter: 'all' | 'reminders'
  onCount: (count: number) => void
}) {
  const { invoke, id: host } = useHost()
  const [saved] = useState(() => lastRoutines(host))
  const [routines, setRoutines] = useState<Routine[]>(saved?.routines ?? [])
  const [runs, setRuns] = useState<RoutineRun[]>(saved?.runs ?? [])
  const [failover, setFailover] = useState<RoutineFailoverStatus | null>(null)
  const [loaded, setLoaded] = useState(false)
  const reload = useCallback(
    () =>
      Promise.all([invoke('routines.list'), invoke('routines.runs'), readFailover(invoke)]).then(
        ([list, history, f]) => {
          setRoutines(list)
          setRuns(history)
          setFailover(f)
          setLoaded(true)
          try {
            storeForHost(host)?.setItem(LAST_ROUTINES, JSON.stringify({ routines: list, runs: history.slice(0, 200) }))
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
  }, [reload, version, offline])
  const viewOnly = useViewOnly()
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<Routine | null>(null)
  // An offline host counts what was last read; the page says it is empty only when every host has nothing.
  const known = loaded || offline
  useEffect(() => {
    if (known) onCount(routines.length)
  }, [known, routines.length, onCount])
  if (!routines.length) return null
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await reload()
    } catch (e) {
      notifyError(errorText(e), 'Routines')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="flex flex-col gap-1.5" aria-label={t('Routines on {0}', { 0: name })}>
      {heading && (
        <h2 className="m-0 mt-4 text-control font-medium text-muted-foreground">{t('On {0}', { 0: name })}</h2>
      )}
      {offline && (
        <p role="status" className="m-0 text-caption text-muted-foreground">
          {t('Offline · last known routines. They run on {0} once it is back.', { 0: name })}
        </p>
      )}
      {editing && (
        <RoutineEditor
          key={editing.id}
          routine={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            void reload()
          }}
        />
      )}
      {byNextRun(filterRoutines(routines, filter)).map((s) => (
        <RoutineCard
          key={s.id}
          routine={s}
          runs={runs.filter((r) => r.routineId === s.id)}
          failover={failover}
          selected={false}
          busy={busy || viewOnly || offline}
          onEdit={() => setEditing(s)}
          onAct={act}
          onOpenRun={() => {}}
        />
      ))}
    </section>
  )
}
const RUN_TEXT = { accent: 'text-primary', warn: 'text-warn', bad: 'text-bad', ok: 'text-(--ok)', muted: '' } as const
const RUN_PILL = {
  accent: 'bg-hover text-primary',
  warn: 'bg-(--warn-wash) text-warn',
  bad: 'bg-(--bad-wash) text-bad',
  ok: 'bg-(--ok-wash) text-(--ok)',
  muted: 'bg-hover text-soft',
} as const
const ICON_BTN =
  'ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground icon p-0 size-(--action-size) flex-none justify-center small-icon p-0 size-(--action-compact)'

/** Runs a routine's history shows at a time. */
const RUN_PAGE = 10

/** One routine as a compact card: name, state and next run on top (actions replace the time on hover), then prompt and meta. */
function RoutineCard({
  routine: s,
  runs,
  failover,
  selected,
  busy,
  onEdit,
  onAct,
  onOpenRun,
}: {
  routine: Routine
  runs: RoutineRun[]
  failover: RoutineFailoverStatus | null
  selected: boolean
  busy: boolean
  onEdit: () => void
  onAct: (work: () => Promise<unknown>) => Promise<void>
  onOpenRun: (run: RoutineRun) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [open, setOpen] = useState(false)
  // Its whole history from the host while open, a page at a time; the recent list shared by every routine refreshes it.
  const history = useCursorPages({
    key: open ? s.id : null,
    // A new run or the newest one changing is what moves the history; the list itself is rebuilt every render.
    refresh: `${runs.length}:${runs[0]?.id}:${runs[0]?.status}`,
    load: (cursor) => invoke('routines.runsPage', s.id, cursor, RUN_PAGE),
    id: (run) => run.id,
    fallback: () => runs,
  })
  const shownRuns = history.loaded ? history.items : runs.slice(0, RUN_PAGE)
  const project =
    s.projectId === NO_PROJECT
      ? t('No project')
      : (ws.projects.find((p) => p.id === s.projectId)?.name ?? t('Unavailable project'))
  const isolated = s.workspaceId && (ws.workspaces.find((w) => w.id === s.workspaceId)?.name ?? t('Isolated workspace'))
  const webhook = s.rule.kind === 'webhook'
  const forge = s.rule.kind === 'forge'
  const viewOnly = useViewOnly()
  const [requestsOpen, setRequestsOpen] = useState(false)
  const standby = failover?.standbys[s.id]
  const standbyName = standby ? (failover?.links.find((link) => link.hostId === standby)?.name ?? standby) : null
  const meta = [
    project,
    isolated,
    failover &&
      (standbyName
        ? t('On {0}, standby {1}', { 0: failover.hostName, 1: standbyName })
        : t('On {0}', { 0: failover.hostName })),
    describeRule(s.rule, t, (day) => Info.weekdays('short', { locale: formatLocale() })[day - 1] ?? String(day)),
    // The zone matters only when it is not the one this computer keeps.
    webhook || forge || s.timezone === systemTimezone() ? null : s.timezone,
  ].filter(Boolean)
  const lastRun = runs[0]
  const idle = s.state !== 'active'
  return (
    <article
      className={`routine-card flex flex-col gap-0.5 rounded-(--radius-m) bg-card px-3 py-2 [&:hover_.row-actions]:flex [&:focus-within_.row-actions]:flex [&:hover_.row-time]:hidden [&:focus-within_.row-time]:hidden ${selected ? 'ring-1 ring-(--line-strong)' : ''}`}
    >
      <div className="flex min-h-7 items-center gap-2">
        {lastRun?.status === 'running' ? (
          <WorkingDot label={t('running')} />
        ) : lastRun?.status === 'needs-input' ? (
          <StateDot kind="dot warn" label={t('needs-input')} />
        ) : webhook ? (
          <Webhook size={14} className="flex-none text-muted-foreground" />
        ) : forge ? (
          <BrandIcon brand="github" className="flex-none text-muted-foreground" />
        ) : (
          <CalendarClock size={14} className="flex-none text-muted-foreground" />
        )}
        <strong className={`min-w-0 truncate text-control font-medium ${idle ? 'text-muted-foreground' : ''}`}>
          {s.name}
        </strong>
        {/* Running on time is the normal case and says nothing; a routine that will not fire says why. */}
        {idle && (
          <Badge variant="outline" className="flex-none rounded-full px-1.5 text-caption text-muted-foreground">
            {s.state === 'paused' ? t('Paused') : t('Completed')}
          </Badge>
        )}
        <span className="min-w-0 flex-1" />
        <span className="row-time flex flex-none items-center gap-1.5 text-caption text-muted-foreground">
          {idle ? null : <Clock size={12} />}
          {webhook
            ? t('On request')
            : forge
              ? t('On GitHub')
              : idle
                ? null
                : formatRoutineTime(s.nextRunAt, s.timezone)}
        </span>
        <span className="row-actions hidden flex-none items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BTN}
            aria-label={t('Run {0} now', { '0': s.name })}
            title={t('Run now')}
            disabled={busy}
            onClick={() => void onAct(() => invoke('routines.runNow', s.id))}
          >
            <Zap size={13} />
          </Button>
          {s.state !== 'completed' && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BTN}
              aria-label={`${s.state === 'paused' ? t('Resume') : t('Pause')} ${s.name}`}
              title={s.state === 'paused' ? t('Resume') : t('Pause')}
              disabled={busy}
              onClick={() => void onAct(() => invoke('routines.pause', s.id, s.state !== 'paused'))}
            >
              {s.state === 'paused' ? <Play size={13} /> : <Pause size={13} />}
            </Button>
          )}
          {!webhook && failover && failover.links.length > 0 && (
            <Menu
              label={t('Move {0} to another host', { 0: s.name })}
              icon={<ArrowRightLeft size={13} />}
              className={ICON_BTN}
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
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BTN}
            aria-label={`${t('Edit')} ${s.name}`}
            title={t('Edit')}
            disabled={busy}
            onClick={onEdit}
          >
            <Pencil size={13} />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BTN}
            aria-label={t('Delete {0}', { '0': s.name })}
            title={t('Delete')}
            disabled={busy}
            onClick={() => {
              if (confirm(t('Delete “{name}”? Its run threads will remain.', { name: s.name })))
                void onAct(() => invoke('routines.delete', s.id))
            }}
          >
            <Trash2 size={13} />
          </Button>
        </span>
      </div>
      <p className="routine-prompt m-0 truncate text-control text-soft" title={s.prompt}>
        {s.prompt}
      </p>
      {s.state === 'paused' && s.pausedReason && (
        <p className="routine-paused m-0 text-caption text-bad" role="status">
          {s.pausedReason}
        </p>
      )}
      {s.movedFrom && (
        <div className="flex flex-wrap items-center gap-2 text-caption text-warn" role="status">
          <span className="min-w-0 flex-1">
            {t('{0} moved to {1} while {2} was offline.', {
              0: s.name,
              1: failover?.hostName ?? t('this host'),
              2: s.movedFrom.hostName,
            })}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 flex-none px-1.5 text-caption"
            disabled={busy}
            onClick={() => void onAct(() => invoke('routines.moveBack', s.id))}
          >
            {t('Move back')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 flex-none px-1.5 text-caption text-muted-foreground"
            disabled={busy}
            onClick={() => void onAct(() => invoke('routines.dismissMoved', s.id))}
          >
            {t('Dismiss')}
          </Button>
        </div>
      )}
      <div className="flex min-h-6 items-center gap-2 text-caption text-muted-foreground">
        <span className="min-w-0 truncate">{meta.join(' · ')}</span>
        {/* How the last run went, without opening the history: a failure should not hide behind a count. */}
        {lastRun && (
          <span className={`flex-none ${RUN_TEXT[runTone(lastRun.status)]}`}>
            {t('Last run {status} · {when}', { status: t(lastRun.status), when: timeAgo(lastRun.dueAt) })}
            {lastRun.step && lastRun.status !== 'completed' && ` · ${runStepText(lastRun.step, t)}`}
          </span>
        )}
        <span className="min-w-0 flex-1" />
        {s.sourceTaskId && ws.tasks.some((task) => task.id === s.sourceTaskId) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 flex-none px-1.5 text-caption text-muted-foreground"
            onClick={() => ws.openTask(s.sourceTaskId!)}
          >
            {t('Open originating thread')}
          </Button>
        )}
        {webhook && (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 flex-none gap-0.5 bg-transparent px-1.5 text-caption text-muted-foreground"
            aria-expanded={requestsOpen}
            onClick={() => setRequestsOpen(!requestsOpen)}
          >
            {t('Address and requests')}
            <ChevronRight size={12} className={`transition-transform ${requestsOpen ? 'rotate-90' : ''}`} />
          </Button>
        )}
        {runs.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 flex-none gap-0.5 bg-transparent px-1.5 text-caption text-muted-foreground"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {t('Recent runs')} · {runs.length}
            <ChevronRight size={12} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
          </Button>
        )}
      </div>
      {webhook && requestsOpen && (
        <WebhookPanel routine={s} runs={runs} invoke={invoke} readOnly={viewOnly} onOpenRun={onOpenRun} />
      )}
      {open && (
        <div className="routine-history mt-1 flex flex-col border-t border-(--line) pt-1">
          {shownRuns.map((r) => (
            <div key={r.id} className="routine-run flex min-h-8 items-center gap-2 text-caption">
              <span
                className={`flex-none rounded-full px-2 text-caption whitespace-nowrap ${RUN_PILL[runTone(r.status)]}`}
              >
                {t(r.status)}
              </span>
              <span className="min-w-0 flex-1 truncate text-soft">
                {formatRoutineTime(r.dueAt, s.timezone)}
                {r.step && r.status !== 'completed' && <span> · {runStepText(r.step, t)}</span>}
                {r.error && <span className="text-muted-foreground"> · {r.error}</span>}
                {r.retryAt && (
                  <span className="text-muted-foreground">
                    {' '}
                    · {t('Retry: ')}
                    {formatRoutineTime(r.retryAt, s.timezone)}
                  </span>
                )}
              </span>
              {r.taskId && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 flex-none px-1.5 text-caption text-muted-foreground"
                  onClick={() => onOpenRun(r)}
                >
                  {t('Open thread')}
                </Button>
              )}
            </div>
          ))}
          {history.more ? (
            <Button
              variant="ghost"
              size="sm"
              className="self-start text-muted-foreground small text-caption"
              disabled={history.loading}
              onClick={() => void history.loadMore().catch(() => {})}
            >
              {t('Show earlier runs')}
            </Button>
          ) : null}
        </div>
      )}
    </article>
  )
}

/** Routines other hosts run that this host keeps a copy of, to take over while their host is offline. */
function StandbyCopies({ status }: { status: RoutineFailoverStatus }) {
  return (
    <section className="flex flex-col gap-1.5" aria-label={t('Standing by')}>
      <h2 className="m-0 mt-4 text-control font-medium text-muted-foreground">{t('Standing by')}</h2>
      {status.copies.map((copy) => (
        <div key={copy.id} className="flex flex-col gap-0.5 rounded-(--radius-m) bg-card px-3 py-2">
          <strong className="min-w-0 truncate text-control font-medium text-muted-foreground">{copy.name}</strong>
          <span className="text-caption text-muted-foreground">
            {t('Runs on {0} · last reached {1}', { 0: copy.hostName, 1: timeAgo(copy.lastReachedAt) })}
          </span>
          {copy.error && (
            <span className="text-caption text-bad" role="status">
              {copy.error}
            </span>
          )}
        </div>
      ))}
    </section>
  )
}

/** A thread a new routine sends into, as the thread menu's Schedule a message… opens it. */
export interface RoutineThread {
  id: string
  title: string
  projectId: string
  workspaceId: string | null
}

function RoutineEditor({
  routine,
  thread,
  onClose,
  onSaved,
}: {
  routine?: Routine
  thread?: RoutineThread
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
  // Runs sent into a thread use its agent, settings, project and checkout, so those choices step aside.
  const target = input.targetTaskId
    ? (ws.tasks.find((task) => task.id === input.targetTaskId)?.title ?? thread?.title ?? t('This thread'))
    : null
  const [previewLoading, setPreviewLoading] = useState(true)
  const [preview, setPreview] = useState<number[]>([]),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false)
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
  // A trigger's name and first prompt fill only what the person has not written yet.
  const fillFromPreset = (name: string, prompt: string) =>
    setInput((i) => ({ ...i, name: i.name.trim() ? i.name : name, prompt: i.prompt.trim() ? i.prompt : prompt }))
  const save = async (scope: 'ask' | 'next' | 'all' = 'ask') => {
    if (scope === 'ask' && runsOn === here.id && asksWhichTimes(routine, input)) {
      setAsking(true)
      return
    }
    setAsking(false)
    setBusy(true)
    setError(null)
    try {
      if (scope === 'next' && routine && preview[0] !== undefined) {
        // Only the next time moves; everything else edited is kept, on the times it had.
        await invoke('routines.save', { ...input, rule: routine.rule }, routine.id)
        await invoke('routines.moveNext', routine.id, preview[0])
        onSaved()
        return
      }
      // A routine moving to another host is created there first; the old one goes only after the person confirms.
      const saved = await invoke('routines.save', input, runsOn === here.id ? routine?.id : undefined)
      if (routine && runsOn !== here.id && saved) setMoved(runsOn)
      else onSaved()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="routine-editor p-5 [border:1px_solid_var(--line)] rounded-(--radius-m) mb-4 bg-fill">
      <div className="routine-card-title [&_h2]:text-heading [&_h2]:font-semibold [&_h2]:m-0 flex items-center gap-2">
        <h2>{routine ? t('Edit routine') : t('New routine')}</h2>
        <span className="grow flex-1 min-w-0 text-left" />
        <Button
          variant="ghost"
          size="icon-sm"
          className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center"
          aria-label={t('Close routine editor')}
          onClick={onClose}
          disabled={busy}
        >
          <X size={15} />
        </Button>
      </div>
      <fieldset
        disabled={busy}
        className="routine-form [&_label]:flex [&_label]:flex-col [&_label]:gap-[7px] [&_label]:text-caption [&_input]:w-full [&_input]:p-[9px_10px] [&_input]:rounded-(--radius-s) [&_input]:[border:1px_solid_transparent] [&_input]:[background:var(--field)] [&_input]:text-inherit [&_input]:[font:inherit] [&_select]:w-full [&_select]:p-[9px_10px] [&_select]:rounded-(--radius-s) [&_select]:[border:1px_solid_transparent] [&_select]:[background:var(--field)] [&_select]:text-inherit [&_select]:[font:inherit] [&_textarea]:w-full [&_textarea]:p-[9px_10px] [&_textarea]:rounded-(--radius-s) [&_textarea]:[border:1px_solid_transparent] [&_textarea]:[background:var(--field)] [&_textarea]:text-inherit [&_textarea]:[font:inherit] [&_textarea]:resize-y [&_textarea]:leading-[1.5] [&_[data-slot='select-trigger']]:p-[9px_10px] [&_[data-slot='select-trigger']]:[background:var(--field)] [&_[data-slot='select-trigger']]:h-auto [border:0] p-0 mt-4 grid gap-4 min-w-0 grid-cols-1 min-[640px]:grid-cols-2 [&_>_*]:min-w-0 [&_>_:is(.routine-wide,_.routine-form-row,_.routine-weekdays,_.routine-preview,_p,_.error,_.routine-form-actions)]:col-span-full"
      >
        {hosts.length > 1 && !target && (
          <label className="routine-wide col-span-full">
            {t('Runs on')}
            <Dropdown
              label={t('Runs on')}
              value={runsOn}
              onChange={(id) => {
                setRunsOn(id)
                // Projects are per host; the new host checks the model when the routine is saved.
                setInput((current) => ({ ...current, projectId: NO_PROJECT, workspaceId: null }))
              }}
              options={hosts.map((computer) => ({ value: computer.id, label: computer.name }))}
            />
          </label>
        )}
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
        <label className="routine-wide col-span-full">
          {t('Name')}
          <Input
            value={input.name}
            maxLength={200}
            placeholder={t('Morning project check')}
            onChange={(e) => setInput({ ...input, name: e.target.value })}
          />
        </label>
        <label className="routine-wide col-span-full">
          {t('What should the agent do?')}
          <Textarea
            rows={3}
            maxLength={100000}
            value={input.prompt}
            placeholder={t('Review unfinished work and identify the next useful action.')}
            onChange={(e) => setInput({ ...input, prompt: e.target.value })}
          />
        </label>
        <label className="routine-wide col-span-full">
          {t('Message for you')}
          <Textarea
            rows={2}
            maxLength={4000}
            value={input.message ?? ''}
            placeholder={t('Sent as written at each time, with no model call. Leave empty for work only.')}
            onChange={(e) => setInput({ ...input, message: e.target.value })}
          />
        </label>
        <RoutineStepsEditor steps={input.steps ?? []} onChange={(steps) => setInput({ ...input, steps })} />
        {target ? (
          <div className="routine-wide col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 rounded-(--radius-s) bg-(--field) p-3 text-caption">
            <span className="min-w-0 flex-1">
              {t('Each run sends this message into {0}, with its agent and settings.', { 0: target })}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setInput({ ...input, targetTaskId: null })}
              disabled={busy}
            >
              {t('Start a new thread each run')}
            </Button>
          </div>
        ) : (
          <div className="routine-form-row grid [grid-template-columns:1fr_1fr] gap-4">
            <label>
              {t('Scope')}
              <Dropdown
                label={t('Scope')}
                value={input.projectId}
                onChange={(projectId) => setInput({ ...input, projectId, workspaceId: null })}
                options={[
                  { value: NO_PROJECT, label: t('No project') },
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
                      .map((w) => ({ value: w.id, label: w.name })),
                  ]}
                />
              </label>
            )}
          </div>
        )}
        {!target && (
          <TriggerPresets
            states={triggerStates}
            disabled={busy}
            onUse={(preset) => setInput((current) => applyPreset(current, { ...preset, name: t(preset.name) }))}
          />
        )}
        <div className="contents">
          <label>
            {t('Frequency')}
            <Dropdown
              label={t('Frequency')}
              value={triggerValue(rule)}
              onChange={(kind) => {
                if (kind === 'timing') return
                if (kind.startsWith('connector:')) {
                  setRule(connectorRule(kind.slice('connector:'.length) as ConnectorEvent))
                  return
                }
                if (kind.startsWith('forge:')) {
                  const event = kind.slice('forge:'.length) as ForgeEvent
                  setRule(forgeRule(event))
                  fillFromPreset(t(FORGE_STARTERS[event].name), FORGE_STARTERS[event].prompt)
                  return
                }
                setRule(ruleForKind(kind as RoutineRule['kind'], onceLocal, input.timezone))
                if (kind === 'webhook') fillFromPreset(t(WEBHOOK_PRESETS[0]!.label), WEBHOOK_PRESETS[0]!.prompt)
              }}
              options={triggerChoices(repoSlugs === null || repoSlugs.length > 0, rule).map((choice) => ({
                ...choice,
                label: t(choice.label),
              }))}
            />
          </label>
        </div>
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
            className="routine-weekdays [&_label]:flex-row [&_label]:items-center [&_input]:w-auto flex gap-3"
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
        {rule.kind === 'webhook' && <WebhookFields rule={rule} onRule={setRule} onPreset={fillFromPreset} />}
        {rule.kind === 'forge' && (
          <ForgeTriggerFields key={rule.event} rule={rule} onRule={setRule} repos={repoSlugs} />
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
        <RoutineScope
          input={input}
          hostId={runsOn}
          routineId={runsOn === here.id ? routine?.id : undefined}
          sendsIntoThread={!!target}
          onChange={setInput}
        />
        {!target && (
          <div className="routine-wide col-span-full">
            <AgentControls
              settings={input.settings}
              onChange={(settings) => setInput({ ...input, settings })}
              disabled={busy}
            />
          </div>
        )}
        {!untimed && (
          <div className="routine-preview grid gap-[7px] [background:var(--field)] rounded-(--radius-s) p-3">
            <strong className="small text-caption">{t('Upcoming runs')}</strong>
            {preview.map((at) => (
              <div className="muted text-muted-foreground small text-caption" key={at}>
                {formatRoutineTime(at, input.timezone)}
              </div>
            ))}
            {previewLoading && <ContentSkeleton rows={3} />}
            {!previewLoading && !preview.length && (
              <div className="muted text-muted-foreground small text-caption">{t('Choose a valid future time.')}</div>
            )}
          </div>
        )}
        <p className="muted text-muted-foreground small text-caption">
          {t('New routines use your system timezone. Saved routines keep their original timezone.')}
        </p>
        {error && (
          <div className="error text-bad small text-caption" role="alert">
            {error}
          </div>
        )}
        {asking && (
          <div
            className="routine-wide col-span-full flex flex-wrap items-center justify-end gap-2 text-caption"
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
        )}
        <div className="routine-form-actions flex justify-end gap-2">
          <Button variant="secondary" className="bg-fill hover:bg-fill-hover" onClick={onClose} type="button">
            {t('Cancel')}
          </Button>
          <Button
            variant="default"
            type="button"
            className={PRIMARY_ACTION_CLASS}
            disabled={
              !canSaveRoutine({
                busy,
                previewLoading,
                preview,
                name: input.name,
                prompt: input.prompt,
                message: input.message,
                steps: input.steps,
                untimed,
              }) ||
              (rule.kind === 'forge' && !repoSlugs?.length)
            }
            onClick={() => void save()}
          >
            {busy ? t('Saving…') : t('Save routine')}
          </Button>
        </div>
      </fieldset>
    </section>
  )
}
export function RoutineChatCard({ routine }: { routine: Routine }) {
  useLanguage()
  const ws = useWorkspace()
  const open = () => showRoutine(ws, routine.id)
  return (
    <div className="routine-chat-card [&_.block]:mt-[5px] flex items-start gap-3 [border:1px_solid_transparent] rounded-(--radius-m) m-[12px_0] p-[15px] bg-fill">
      <CalendarClock size={16} />
      <div className="grow flex-1 min-w-0 text-left">
        <strong>{routine.name}</strong>
        <span className="muted text-muted-foreground small text-caption block block">
          {routine.rule.kind === 'webhook'
            ? t('When a request arrives')
            : routine.rule.kind === 'forge'
              ? describeRule(routine.rule, t, String)
              : `${routine.rule.kind === 'once' ? t('Runs once') : t(routine.rule.kind)} · ${routine.timezone}`}
        </span>
        <span className="small text-caption block block">{formatRoutineTime(routine.nextRunAt, routine.timezone)}</span>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover small text-caption"
        onClick={open}
      >
        {t('Open routine')}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover small text-caption"
        onClick={open}
      >
        {t('Edit')}
      </Button>
    </div>
  )
}
