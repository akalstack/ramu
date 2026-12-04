import { PageSchedules } from './pages/PageSchedules'
import { showRoutine } from './routineLinks'
import { PRIMARY_ACTION_CLASS } from '@/components/button-classes'
import { useSettingsEvents, useSettingsInvoke } from './settings/SettingsScope'
import { ContentSkeleton } from '@/components/content-skeleton'
import { errorText } from './lib/errors'
import { SettingsRow } from '@/components/settings-row'
import { t, useLanguage, formatLocale } from './i18n'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { systemTimezone } from '@ramu/shared/workspace/timezone'
import { Badge } from '@/components/ui/badge'
import { Dropdown, Menu, timeAgo } from './Menu'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/desktop-button'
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
import { StateDot, WorkingDot } from './sidebar/projects/TaskStateIcon'
import { runTone } from '@ramu/shared/scheduleRuns'
import { runStepText } from '@ramu/shared/scheduleSteps'
import { ScheduleStepsEditor } from './ScheduleSteps'
import { WebhookFields, WebhookPanel } from './WebhookSchedule'
import { WEBHOOK_PRESETS } from '@ramu/shared/webhooks'
import { useCallback, useEffect, useState } from 'react'
import { DateTime, Info } from 'luxon'
import {
  NO_PROJECT,
  type Schedule,
  type ScheduleInput,
  type ScheduleRule,
  type ScheduleRun,
  type BackgroundStatus,
  type RoutineFailoverStatus,
} from '@ramu/shared/types'
import { AgentControls } from './chat/AgentControls'
import { useModelSets } from './models/ModelSets'
import { useAppSettings } from './settings/AppSettings'
import { useStagedValue } from './settings/stagedChanges'
import { useHostRuntime, useWorkspace, useWorkspacesOf } from './workspace/workspace'
import { HostProvider, useHost } from './workspace/HostProvider'
import { useComputers } from './workspace/computers'
import { useRestartingHosts } from './workspace/restartingHosts'
import { ownHostId } from './hosts'
import { invokerFor } from './ipc'
import { storeForHost } from './hostStorage'
import { useCursorPages } from './lib/useCursorPages'
import { useViewOnly } from './composer/useViewOnly'
import { VIEW_ONLY_WRITE_NOTICE } from './composer/viewerAccess'
import { notifyError } from './chat/Notifications'
import { TerminalCommandButton, terminalCommandHelp, useTerminalCommand } from './settings/TerminalCommand'
import {
  byNextRun,
  describeRule,
  canSaveSchedule,
  defaultScheduleInput,
  threadScheduleInput,
  onceIso,
  onceLocalValue,
  ruleForKind,
  setWeekday,
  triggerChoices,
  triggerValue,
} from './scheduleForm'
import { ForgeTriggerFields } from './ForgeTriggerFields'
import { BrandIcon } from '@/components/brand-icon'
import { FORGE_STARTERS, forgeRule } from '@ramu/shared/forgeTriggers'
import type { ForgeEvent } from '@ramu/shared/types'

export function formatScheduleTime(at: number | null, zone: string): string {
  return at === null
    ? t('No upcoming run')
    : DateTime.fromMillis(at, { zone, locale: formatLocale() }).toFormat('ccc, LLL d · HH:mm ZZZZ')
}
export function useSchedules() {
  useLanguage()
  const [schedules, setSchedules] = useState<Schedule[]>([]),
    [runs, setRuns] = useState<ScheduleRun[]>([])
  const [loading, setLoading] = useState(true)
  const [failover, setFailover] = useState<RoutineFailoverStatus | null>(null)
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const reload = useCallback(async () => {
    try {
      const [s, r, f] = await Promise.all([invoke('schedules.list'), invoke('schedules.runs'), readFailover(invoke)])
      setSchedules(s)
      setRuns(r)
      setFailover(f)
    } finally {
      setLoading(false)
    }
  }, [invoke])
  useEffect(() => {
    void reload().catch((e) => notifyError(errorText(e), 'Schedules'))
    const off = on('automation:changed', () => {
      void reload().catch(() => {})
    })
    return off
  }, [reload, on])
  return { schedules, runs, failover, reload, loading }
}
/** Where a host's routines fail over to; null from a host too old to move routines. */
const readFailover = (invoke: ReturnType<typeof useHost>['invoke']) => invoke('schedules.failover').catch(() => null)
export function SchedulesPage({
  createRequested = false,
  onCreateHandled,
}: {
  createRequested?: boolean
  onCreateHandled?: () => void
}) {
  useLanguage()
  const ws = useWorkspace(),
    { schedules, runs, failover, reload, loading } = useSchedules()
  const viewOnly = useViewOnly()
  // The sidebar's host filter applies here as it does to threads: All hosts lists every connected host's schedules,
  // one host lists only its own. Each schedule still lives on, and is fired by, its host.
  const own = useHost().id
  const computers = useComputers()
  const scope = computers?.scope ?? null
  const showOwn = !scope || scope === own
  // An offline host still lists its schedules as last seen, as the phone does; acting on them waits for it.
  const others = (computers?.computers ?? []).filter(
    (computer) => computer.id !== own && computer.status !== 'rejected' && (!scope || computer.id === scope),
  )
  const ownName = computers?.computers.find((computer) => computer.id === own)?.name
  // Bumped after the page's editor saves, so another host's list reads its schedules again at once.
  const [version, setVersion] = useState(0)
  // How many schedules each other host listed, once read; the page is empty only when every host is.
  const [counts, setCounts] = useState<Record<string, number>>({})
  const counted = useCallback((host: string, count: number) => {
    setCounts((current) => (current[host] === count ? current : { ...current, [host]: count }))
  }, [])
  const othersEmpty = others.every((computer) => counts[computer.id] === 0)
  const [editing, setEditing] = useState<Schedule | 'new' | ScheduleThread | null>(null),
    [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!createRequested) return
    setSelected(null)
    setEditing('new')
    onCreateHandled?.()
  }, [createRequested, onCreateHandled])
  useEffect(() => {
    const select = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: string; thread?: ScheduleThread } | undefined>).detail
      const id = detail?.id
      setSelected(id ?? null)
      setEditing(id ? (schedules.find((s) => s.id === id) ?? null) : (detail?.thread ?? 'new'))
    }
    window.addEventListener('ramu:schedule', select)
    return () => window.removeEventListener('ramu:schedule', select)
  }, [schedules])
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
  const openRun = async (run: ScheduleRun) => {
    if (!run.taskId) return
    await ws.refresh()
    ws.openTask(run.taskId)
    if (run.sessionId) ws.openView(run.taskId, { kind: 'agent', sessionId: run.sessionId })
  }
  return (
    <div className="automation-page h-full w-full overflow-auto [scrollbar-gutter:stable]">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-6 pt-6 pb-10">
        <header className="automation-heading [&_h1]:text-heading [&_h1]:font-semibold [&_h1]:tracking-[-0.01em] [&_h1]:m-[0_0_4px] [&_p]:m-0 [&_p]:text-control flex items-center justify-between gap-5 mb-6">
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
            {t('New schedule')}
          </Button>
        </header>
        {error && (
          <p className="error text-bad" role="alert">
            {error}
          </p>
        )}
        {editing && (
          // A new schedule starts on the host in view; its Runs on still moves it.
          <HostProvider hostId={showOwn ? undefined : scope!}>
            <ScheduleEditor
              key={editing === 'new' ? 'new' : editing.id}
              schedule={editing === 'new' || !('rule' in editing) ? undefined : editing}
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
        {!editing && showOwn && others.length > 0 && schedules.length > 0 && ownName && (
          <h2 className="m-0 text-control font-medium text-muted-foreground">{t('On {0}', { 0: ownName })}</h2>
        )}
        {!editing && showOwn && loading && <ContentSkeleton variant="cards" rows={3} />}
        {!editing && (!showOwn || (!loading && !schedules.length)) && othersEmpty && (
          <ScheduleEmpty viewOnly={viewOnly} onCreate={() => setEditing('new')} />
        )}
        {!editing && showOwn && schedules.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {byNextRun(schedules).map((s) => (
              <ScheduleCard
                key={s.id}
                schedule={s}
                runs={runs.filter((r) => r.scheduleId === s.id)}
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
        {!editing && showOwn && <PageSchedules />}
        {!editing &&
          others.map((computer) => (
            <HostProvider key={computer.id} hostId={computer.id}>
              <HostScheduleList
                name={computer.name}
                offline={computer.status !== 'connected'}
                heading={showOwn || others.length > 1}
                version={version}
                onCount={(count) => counted(computer.id, count)}
              />
            </HostProvider>
          ))}
      </div>
    </div>
  )
}

/** What a schedule is for, as examples, on a page with none yet. */
const SCHEDULE_IDEAS = [
  'Every weekday at 9:00, summarize new issues and pull requests',
  'Every night, run the tests and fix what broke',
  'Every Friday, update dependencies and open a pull request',
]

/** No schedule on any host: what schedules are for, a few ideas, and the way to make the first one. */
function ScheduleEmpty({ viewOnly, onCreate }: { viewOnly: boolean; onCreate: () => void }) {
  return (
    <Empty className="automation-empty mt-6 border border-dashed border-line">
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
          {SCHEDULE_IDEAS.map((idea) => (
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
          {t('Create your first schedule')}
        </Button>
      </EmptyContent>
    </Empty>
  )
}

/** What this device last read of a host's schedules, so they still list while it is offline. */
const LAST_SCHEDULES = 'last-schedules'
function lastSchedules(host: string): { schedules: Schedule[]; runs: ScheduleRun[] } | null {
  try {
    const saved = JSON.parse(storeForHost(host)?.getItem(LAST_SCHEDULES) ?? 'null')
    return saved && Array.isArray(saved.schedules) && Array.isArray(saved.runs) ? saved : null
  } catch {
    return null
  }
}

/**
 * Another host's schedules, read from that host; `heading` names it when the page lists several hosts. While the host
 * is offline it shows what was last read, and nothing on it can be run or changed until it is back.
 */
function HostScheduleList({
  name,
  offline,
  heading,
  version,
  onCount,
}: {
  name: string
  offline: boolean
  heading: boolean
  version: number
  onCount: (count: number) => void
}) {
  const { invoke, id: host } = useHost()
  const [saved] = useState(() => lastSchedules(host))
  const [schedules, setSchedules] = useState<Schedule[]>(saved?.schedules ?? [])
  const [runs, setRuns] = useState<ScheduleRun[]>(saved?.runs ?? [])
  const [failover, setFailover] = useState<RoutineFailoverStatus | null>(null)
  const [loaded, setLoaded] = useState(false)
  const reload = useCallback(
    () =>
      Promise.all([invoke('schedules.list'), invoke('schedules.runs'), readFailover(invoke)]).then(
        ([list, history, f]) => {
          setSchedules(list)
          setRuns(history)
          setFailover(f)
          setLoaded(true)
          try {
            storeForHost(host)?.setItem(
              LAST_SCHEDULES,
              JSON.stringify({ schedules: list, runs: history.slice(0, 200) }),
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
  }, [reload, version, offline])
  const viewOnly = useViewOnly()
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<Schedule | null>(null)
  // An offline host counts what was last read; the page says it is empty only when every host has nothing.
  const known = loaded || offline
  useEffect(() => {
    if (known) onCount(schedules.length)
  }, [known, schedules.length, onCount])
  if (!schedules.length) return null
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await reload()
    } catch (e) {
      notifyError(errorText(e), 'Schedules')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="flex flex-col gap-1.5" aria-label={t('Schedules on {0}', { 0: name })}>
      {heading && (
        <h2 className="m-0 mt-4 text-control font-medium text-muted-foreground">{t('On {0}', { 0: name })}</h2>
      )}
      {offline && (
        <p role="status" className="m-0 text-caption text-muted-foreground">
          {t('Offline · last known schedules. They run on {0} once it is back.', { 0: name })}
        </p>
      )}
      {editing && (
        <ScheduleEditor
          key={editing.id}
          schedule={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            void reload()
          }}
        />
      )}
      {byNextRun(schedules).map((s) => (
        <ScheduleCard
          key={s.id}
          schedule={s}
          runs={runs.filter((r) => r.scheduleId === s.id)}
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

/** Runs a schedule's history shows at a time. */
const RUN_PAGE = 10

/** One schedule as a compact card: name, state and next run on top (actions replace the time on hover), then prompt and meta. */
function ScheduleCard({
  schedule: s,
  runs,
  failover,
  selected,
  busy,
  onEdit,
  onAct,
  onOpenRun,
}: {
  schedule: Schedule
  runs: ScheduleRun[]
  failover: RoutineFailoverStatus | null
  selected: boolean
  busy: boolean
  onEdit: () => void
  onAct: (work: () => Promise<unknown>) => Promise<void>
  onOpenRun: (run: ScheduleRun) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [open, setOpen] = useState(false)
  // Its whole history from the host while open, a page at a time; the recent list shared by every schedule refreshes it.
  const history = useCursorPages({
    key: open ? s.id : null,
    // A new run or the newest one changing is what moves the history; the list itself is rebuilt every render.
    refresh: `${runs.length}:${runs[0]?.id}:${runs[0]?.status}`,
    load: (cursor) => invoke('schedules.runsPage', s.id, cursor, RUN_PAGE),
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
      className={`schedule-card flex flex-col gap-0.5 rounded-(--radius-m) bg-card px-3 py-2 [&:hover_.row-actions]:flex [&:focus-within_.row-actions]:flex [&:hover_.row-time]:hidden [&:focus-within_.row-time]:hidden ${selected ? 'ring-1 ring-(--line-strong)' : ''}`}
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
        {/* Running on time is the normal case and says nothing; a schedule that will not fire says why. */}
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
                : formatScheduleTime(s.nextRunAt, s.timezone)}
        </span>
        <span className="row-actions hidden flex-none items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BTN}
            aria-label={t('Run {0} now', { '0': s.name })}
            title={t('Run now')}
            disabled={busy}
            onClick={() => void onAct(() => invoke('schedules.runNow', s.id))}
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
              onClick={() => void onAct(() => invoke('schedules.pause', s.id, s.state !== 'paused'))}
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
                  onSelect: () => void onAct(() => invoke('schedules.move', s.id, link.id)),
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
                void onAct(() => invoke('schedules.delete', s.id))
            }}
          >
            <Trash2 size={13} />
          </Button>
        </span>
      </div>
      <p className="schedule-prompt m-0 truncate text-control text-soft" title={s.prompt}>
        {s.prompt}
      </p>
      {s.state === 'paused' && s.pausedReason && (
        <p className="schedule-paused m-0 text-caption text-bad" role="status">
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
            onClick={() => void onAct(() => invoke('schedules.moveBack', s.id))}
          >
            {t('Move back')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 flex-none px-1.5 text-caption text-muted-foreground"
            disabled={busy}
            onClick={() => void onAct(() => invoke('schedules.dismissMoved', s.id))}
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
        <WebhookPanel schedule={s} runs={runs} invoke={invoke} readOnly={viewOnly} onOpenRun={onOpenRun} />
      )}
      {open && (
        <div className="schedule-history mt-1 flex flex-col border-t border-(--line) pt-1">
          {shownRuns.map((r) => (
            <div key={r.id} className="schedule-run flex min-h-8 items-center gap-2 text-caption">
              <span
                className={`flex-none rounded-full px-2 text-caption whitespace-nowrap ${RUN_PILL[runTone(r.status)]}`}
              >
                {t(r.status)}
              </span>
              <span className="min-w-0 flex-1 truncate text-soft">
                {formatScheduleTime(r.dueAt, s.timezone)}
                {r.step && r.status !== 'completed' && <span> · {runStepText(r.step, t)}</span>}
                {r.error && <span className="text-muted-foreground"> · {r.error}</span>}
                {r.retryAt && (
                  <span className="text-muted-foreground">
                    {' '}
                    · {t('Retry: ')}
                    {formatScheduleTime(r.retryAt, s.timezone)}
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

/** A thread a new schedule sends into, as the thread menu's Schedule a message… opens it. */
export interface ScheduleThread {
  id: string
  title: string
  projectId: string
  workspaceId: string | null
}

function ScheduleEditor({
  schedule,
  thread,
  onClose,
  onSaved,
}: {
  schedule?: Schedule
  thread?: ScheduleThread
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
  const [input, setInput] = useState<ScheduleInput>(() => {
    if (schedule) return schedule
    if (thread) return threadScheduleInput(initialSettings, systemTimezone(), thread)
    return defaultScheduleInput(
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
  const [onceLocal, setOnceLocal] = useState(() => onceLocalValue(schedule?.rule, input.timezone))
  useEffect(() => {
    let disposed = false
    setPreviewLoading(true)
    const timer = setTimeout(() => {
      void invoke('schedules.preview', input.rule, input.timezone).then(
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
  const setRule = (rule: ScheduleRule) => setInput((i) => ({ ...i, rule }))
  const untimed = rule.kind === 'webhook' || rule.kind === 'forge'
  // The project's GitHub repositories decide whether the new issue and pull request triggers can find anything.
  const [githubRepos, setGithubRepos] = useState<{ projectId: string; slugs: string[] } | null>(null)
  useEffect(() => {
    if (input.projectId === NO_PROJECT) return
    let disposed = false
    const projectId = input.projectId
    void invokerFor(runsOn)('schedules.projectGithubRepos', projectId).then(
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
  // The linked hosts the routine can stand by on, read from the host it runs on; an older host has none to offer.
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
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      // A schedule moving to another host is created there first; the old one goes only after the person confirms.
      const saved = await invoke('schedules.save', input, runsOn === here.id ? schedule?.id : undefined)
      if (schedule && runsOn !== here.id && saved) setMoved(runsOn)
      else onSaved()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="schedule-editor p-5 [border:1px_solid_var(--line)] rounded-(--radius-m) mb-4 bg-fill">
      <div className="schedule-card-title [&_h2]:text-heading [&_h2]:font-semibold [&_h2]:m-0 flex items-center gap-2">
        <h2>{schedule ? t('Edit schedule') : t('New schedule')}</h2>
        <span className="grow flex-1 min-w-0 text-left" />
        <Button
          variant="ghost"
          size="icon-sm"
          className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center"
          aria-label={t('Close schedule editor')}
          onClick={onClose}
          disabled={busy}
        >
          <X size={15} />
        </Button>
      </div>
      <fieldset
        disabled={busy}
        className="schedule-form [&_label]:flex [&_label]:flex-col [&_label]:gap-[7px] [&_label]:text-caption [&_input]:w-full [&_input]:p-[9px_10px] [&_input]:rounded-(--radius-s) [&_input]:[border:1px_solid_transparent] [&_input]:[background:var(--field)] [&_input]:text-inherit [&_input]:[font:inherit] [&_select]:w-full [&_select]:p-[9px_10px] [&_select]:rounded-(--radius-s) [&_select]:[border:1px_solid_transparent] [&_select]:[background:var(--field)] [&_select]:text-inherit [&_select]:[font:inherit] [&_textarea]:w-full [&_textarea]:p-[9px_10px] [&_textarea]:rounded-(--radius-s) [&_textarea]:[border:1px_solid_transparent] [&_textarea]:[background:var(--field)] [&_textarea]:text-inherit [&_textarea]:[font:inherit] [&_textarea]:resize-y [&_textarea]:leading-[1.5] [&_[data-slot='select-trigger']]:p-[9px_10px] [&_[data-slot='select-trigger']]:[background:var(--field)] [&_[data-slot='select-trigger']]:h-auto [border:0] p-0 mt-4 grid gap-4 min-w-0 grid-cols-1 min-[640px]:grid-cols-2 [&_>_*]:min-w-0 [&_>_:is(.schedule-wide,_.schedule-form-row,_.schedule-weekdays,_.schedule-preview,_p,_.error,_.schedule-form-actions)]:col-span-full"
      >
        {hosts.length > 1 && !target && (
          <label className="schedule-wide col-span-full">
            {t('Runs on')}
            <Dropdown
              label={t('Runs on')}
              value={runsOn}
              onChange={(id) => {
                setRunsOn(id)
                // Projects are per host; the new host checks the model when the schedule is saved.
                setInput((current) => ({ ...current, projectId: NO_PROJECT, workspaceId: null }))
              }}
              options={hosts.map((computer) => ({ value: computer.id, label: computer.name }))}
            />
          </label>
        )}
        {moved && schedule && (
          <div className="schedule-wide col-span-full flex flex-wrap items-center gap-2 text-caption" role="status">
            {t('Saved on {0}. Remove it from {1}?', {
              0: hosts.find((computer) => computer.id === moved)?.name ?? '',
              1: hosts.find((computer) => computer.id === here.id)?.name ?? '',
            })}
            <Button
              size="xs"
              type="button"
              onClick={() =>
                void here.invoke('schedules.delete', schedule.id).then(onSaved, (e) => setError(errorText(e)))
              }
            >
              {t('Remove')}
            </Button>
            <Button size="xs" variant="ghost" type="button" onClick={onSaved}>
              {t('Keep both')}
            </Button>
          </div>
        )}
        <label className="schedule-wide col-span-full">
          {t('Name')}
          <Input
            value={input.name}
            maxLength={200}
            placeholder={t('Morning project check')}
            onChange={(e) => setInput({ ...input, name: e.target.value })}
          />
        </label>
        <label className="schedule-wide col-span-full">
          {t('What should the agent do?')}
          <Textarea
            rows={3}
            maxLength={100000}
            value={input.prompt}
            placeholder={t('Review unfinished work and identify the next useful action.')}
            onChange={(e) => setInput({ ...input, prompt: e.target.value })}
          />
        </label>
        <ScheduleStepsEditor steps={input.steps ?? []} onChange={(steps) => setInput({ ...input, steps })} />
        {target ? (
          <div className="schedule-wide col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 rounded-(--radius-s) bg-(--field) p-3 text-caption">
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
          <div className="schedule-form-row grid [grid-template-columns:1fr_1fr] gap-4">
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
        <div className="contents">
          <label>
            {t('Frequency')}
            <Dropdown
              label={t('Frequency')}
              value={triggerValue(rule)}
              onChange={(kind) => {
                if (kind.startsWith('forge:')) {
                  const event = kind.slice('forge:'.length) as ForgeEvent
                  setRule(forgeRule(event))
                  fillFromPreset(t(FORGE_STARTERS[event].name), FORGE_STARTERS[event].prompt)
                  return
                }
                setRule(ruleForKind(kind as ScheduleRule['kind'], onceLocal, input.timezone))
                if (kind === 'webhook') fillFromPreset(t(WEBHOOK_PRESETS[0]!.label), WEBHOOK_PRESETS[0]!.prompt)
              }}
              options={triggerChoices(repoSlugs === null || repoSlugs.length > 0).map((choice) => ({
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
            className="schedule-weekdays [&_label]:flex-row [&_label]:items-center [&_input]:w-auto flex gap-3"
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
          <label className="schedule-wide col-span-full">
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
          <label className="schedule-wide col-span-full">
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
                'Keeps a copy and runs this schedule while its host is offline, with its own sign-ins. Automatic picks a linked host that keeps working while you are away.',
              )}
            </span>
          </label>
        )}
        {!target && (
          <div className="schedule-wide col-span-full">
            <AgentControls
              settings={input.settings}
              onChange={(settings) => setInput({ ...input, settings })}
              disabled={busy}
            />
          </div>
        )}
        {!untimed && (
          <div className="schedule-preview grid gap-[7px] [background:var(--field)] rounded-(--radius-s) p-3">
            <strong className="small text-caption">{t('Upcoming runs')}</strong>
            {preview.map((at) => (
              <div className="muted text-muted-foreground small text-caption" key={at}>
                {formatScheduleTime(at, input.timezone)}
              </div>
            ))}
            {previewLoading && <ContentSkeleton rows={3} />}
            {!previewLoading && !preview.length && (
              <div className="muted text-muted-foreground small text-caption">{t('Choose a valid future time.')}</div>
            )}
          </div>
        )}
        <p className="muted text-muted-foreground small text-caption">
          {t('New schedules use your system timezone. Saved schedules keep their original timezone.')}
        </p>
        {error && (
          <div className="error text-bad small text-caption" role="alert">
            {error}
          </div>
        )}
        <div className="schedule-form-actions flex justify-end gap-2">
          <Button variant="secondary" className="bg-fill hover:bg-fill-hover" onClick={onClose} type="button">
            {t('Cancel')}
          </Button>
          <Button
            variant="default"
            type="button"
            className={PRIMARY_ACTION_CLASS}
            disabled={
              !canSaveSchedule({
                busy,
                previewLoading,
                preview,
                name: input.name,
                prompt: input.prompt,
                steps: input.steps,
                untimed,
              }) ||
              (rule.kind === 'forge' && !repoSlugs?.length)
            }
            onClick={() => void save()}
          >
            {busy ? t('Saving…') : t('Save schedule')}
          </Button>
        </div>
      </fieldset>
    </section>
  )
}
export function BackgroundControls({ compact = false, onInstalled }: { compact?: boolean; onInstalled?: () => void }) {
  const invoke = useSettingsInvoke()
  const on = useSettingsEvents()
  useLanguage()
  const app = useAppSettings()
  const [status, setStatus] = useState<BackgroundStatus | null>(null),
    [connected, setConnected] = useState(true),
    [busy, setBusy] = useState(false)
  const reload = () =>
    invoke('background.status').then(
      (s) => {
        setStatus(s)
        setConnected(true)
      },
      () => setConnected(false),
    )
  useEffect(() => {
    void reload()
    return on('background:connection', ({ connected, resumed }) => {
      setConnected(connected)
      if (connected && !resumed) void reload()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [mount only] by design; the values it reads beyond these are current as of that run
  }, [])
  // Keep running and Start at login wait for Save changes like the rest of Settings; outside Settings they apply at once.
  const [keepRunning, stageKeepRunning] = useStagedValue(
    'background.keepRunning',
    status?.keepRunning ?? false,
    async (value: boolean) => {
      await invoke('background.keepRunning', value)
      await reload()
    },
  )
  const [startAtLogin, stageStartAtLogin] = useStagedValue(
    'background.login',
    status?.loginEnabled ?? false,
    async (value: boolean) => {
      const result = await invoke('background.login', value)
      if (result?.firstInstall) {
        onInstalled?.()
        await app.reload()
      }
      await reload()
    },
  )
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await reload()
    } catch (e) {
      notifyError(errorText(e), 'Background service')
    } finally {
      setBusy(false)
    }
  }
  // Only the desktop can install a login item, and only for its own host on macOS or Linux with systemd.
  const loginSupported = !!status?.loginSupported
  // Keep running is reported only for this computer's own service, the one this app can restart.
  const own = status?.keepRunning !== undefined
  const restarting = useRestartingHosts().has(ownHostId()) && own
  // Another host restarts under its own service manager; this waits until it answers again with a new process.
  const [restartingThere, setRestartingThere] = useState(false)
  const restartThere = async () => {
    const before = status?.pid
    setRestartingThere(true)
    try {
      await invoke('background.restart')
      for (let tries = 0; tries < 45; tries++) {
        await new Promise((resolve) => setTimeout(resolve, 2000))
        const next = await invoke('background.status').catch(() => null)
        if (next && next.pid !== before) {
          setStatus(next)
          setConnected(true)
          return
        }
      }
      notifyError(t('The host has not answered since it restarted.'), t('Restart service'))
    } catch (e) {
      notifyError(errorText(e), t('Restart service'))
    } finally {
      setRestartingThere(false)
    }
  }
  // Running is the normal state and the status bar already shows when it is not; only a stopped service needs a prompt here.
  if (compact)
    return connected ? null : (
      <span className="inline-flex items-center gap-2 text-control text-muted-foreground" role="status">
        <span className={`size-1.5 rounded-full ${restarting ? 'animate-pulse bg-muted-foreground' : 'bg-(--warn)'}`} />
        {restarting ? t('Restarting…') : t('Background service stopped')}
        {!restarting && (
          <Button
            variant="secondary"
            size="sm"
            className="bg-fill hover:bg-fill-hover"
            disabled={busy}
            onClick={() => void act(() => invoke('background.start'))}
          >
            {t('Start')}
          </Button>
        )}
      </span>
    )
  return (
    <>
      <SettingsRow className="">
        <span>
          <strong>{t('Background service')}</strong>
          <span className="muted text-muted-foreground block block small text-caption">
            {status?.keepRunning === false
              ? t('Runs while Ramu is open, and stops when you close it.')
              : t('Threads and schedules keep running when Ramu closes. The host must stay awake.')}
          </span>
          <span className="muted text-muted-foreground block block small text-caption">
            {restarting
              ? t('Restarting…')
              : connected
                ? t('Running · PID {0}', { '0': status?.pid ?? '…' })
                : t('Stopped')}
          </span>
        </span>
        {/* Restart is the one action: stopping from here would leave nothing running to reconnect to. To keep it from
            running, turn off Keep running when Ramu closes, or use `ramu stop` in a terminal. */}
        {restarting || (connected && own) ? (
          <Button
            variant="secondary"
            className="bg-fill hover:bg-fill-hover"
            disabled={busy || restarting}
            onClick={() => void act(() => invoke('background.restartService', 'keep'))}
          >
            {t('Restart service')}
          </Button>
        ) : connected && status?.restartable ? (
          // Another host whose service manager starts it again, so restarting it from here never leaves it off.
          <Button
            variant="secondary"
            className="bg-fill hover:bg-fill-hover"
            disabled={busy || restartingThere}
            onClick={() => void restartThere()}
          >
            {restartingThere ? t('Restarting…') : t('Restart service')}
          </Button>
        ) : (
          !connected && (
            <Button
              variant="secondary"
              className="bg-fill hover:bg-fill-hover"
              disabled={busy}
              onClick={() => void act(() => invoke('background.start'))}
            >
              {t('Start')}
            </Button>
          )
        )}
      </SettingsRow>
      {status?.keepRunning !== undefined && (
        <SettingsRow className="settings-toggle">
          <span>
            <strong>{t('Keep running when Ramu closes')}</strong>
            <span className="muted text-muted-foreground small text-caption block block">
              {keepRunning
                ? t('Threads, schedules and your paired devices keep working after you close Ramu.')
                : t(
                    'Closing Ramu stops the service: running threads stop, schedules wait, and paired devices can’t connect until you open Ramu again.',
                  )}
            </span>
          </span>
          <Switch
            aria-label={t('Keep running when Ramu closes')}
            checked={keepRunning}
            disabled={busy}
            onCheckedChange={(checked) => {
              stageKeepRunning(checked)
              // Start at login needs the service to outlive the app, so turning that off takes it along.
              if (!checked && startAtLogin) stageStartAtLogin(false)
            }}
          />
        </SettingsRow>
      )}
      {loginSupported && (
        <SettingsRow className="settings-toggle">
          <span>
            <strong>{t('Start at login')}</strong>
            <span className="muted text-muted-foreground small text-caption block block">
              {!keepRunning
                ? t('Needs Keep running when Ramu closes.')
                : t(
                    'Start the background service when you sign in. The first time, Keep host awake turns on too, while plugged in.',
                  )}
            </span>
          </span>
          <Switch
            aria-label={t('Start at login')}
            checked={startAtLogin}
            disabled={busy || !connected || !keepRunning}
            onCheckedChange={stageStartAtLogin}
          />
        </SettingsRow>
      )}
      <TerminalCommandRow />
    </>
  )
}
/** The `ramu` command for this computer's terminals, which runs the CLI inside this app. */
function TerminalCommandRow() {
  const command = useTerminalCommand((message) => message && notifyError(message, 'Terminal command'))
  if (!command.status) return null
  return (
    <SettingsRow className="">
      <span>
        <strong>{t('Terminal command')}</strong>
        <span className="muted text-muted-foreground block small text-caption">
          {terminalCommandHelp(command.status)}
        </span>
      </span>
      <TerminalCommandButton command={command} />
    </SettingsRow>
  )
}

export function ScheduleChatCard({ schedule }: { schedule: Schedule }) {
  useLanguage()
  const ws = useWorkspace()
  const open = () => showRoutine(ws, schedule.id)
  return (
    <div className="schedule-chat-card [&_.block]:mt-[5px] flex items-start gap-3 [border:1px_solid_transparent] rounded-(--radius-m) m-[12px_0] p-[15px] bg-fill">
      <CalendarClock size={16} />
      <div className="grow flex-1 min-w-0 text-left">
        <strong>{schedule.name}</strong>
        <span className="muted text-muted-foreground small text-caption block block">
          {schedule.rule.kind === 'webhook'
            ? t('When a request arrives')
            : schedule.rule.kind === 'forge'
              ? describeRule(schedule.rule, t, String)
              : `${schedule.rule.kind === 'once' ? t('Runs once') : t(schedule.rule.kind)} · ${schedule.timezone}`}
        </span>
        <span className="small text-caption block block">
          {formatScheduleTime(schedule.nextRunAt, schedule.timezone)}
        </span>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover small text-caption"
        onClick={open}
      >
        {t('Open schedule')}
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
