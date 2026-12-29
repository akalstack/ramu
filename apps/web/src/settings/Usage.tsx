import { useShownModels } from '../models/shownModel'
import { LoginBadge } from '../models/LoginBadge'
import { barsWithRoom, usageBars, type UsageBarEntry } from './usageBars'
import { loginBadge, type LoginBadge as Badge } from '@ramu/shared/providers/loginBadge'
import { loginCount, loginMark, loginLine, planCells, planColumns, planWindow } from '@ramu/shared/usage/planLimits'
import { useModelLimits } from './modelLimits'
import { keepReading, lastReading } from '../lib/lastReading'
import {
  chosenFirst,
  loginRows,
  providerLoginRows,
  type ChosenPlan,
  type HostLogins as SharedHostLogins,
  type LoginRow as SharedLoginRow,
} from '@ramu/shared/usageAcrossHosts'
import { useComputers } from '../workspace/computers'
import {
  groupReadingsByPlan,
  usageLeftPercent,
  usageTone,
  usagePercent,
  usageOnlyAtLimit,
  usagePace,
} from '@ramu/shared/usage/presentation'
export { usageTone } from '@ramu/shared/usage/presentation'
import { t, useLanguage, formatLocale } from '../i18n'
import { Button } from '@/components/desktop-button'
import { STATUS_BUTTON_CLASS } from '@/components/button-classes'
import { InlineLink } from '@/components/inline-action'
import { MarkedBar } from '@/components/meter'
import { cn } from 'cn'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AgentProvider, ContextUsage, UsageReading } from '@ramu/shared/types'
import { threadCostWords, type ThreadCost } from '@ramu/shared/usageCost'
import { useThreadCostShown } from '../usage/threadCostDisplay'
import { providerEnabled, providerName, type AccountLogin } from '@ramu/shared/providers/providers'
import { bridge, invokeOn, invokerFor, ramu } from '../ipc'
import { ownHostId } from '../hosts'
import { showUsage } from '../usage/showUsage'
import { useHost } from '../workspace/HostProvider'
import { useCurrency } from '../usage/currency'
import { useHostRuntime } from '../workspace/workspace'
import { ProviderIcon } from '../models/ProviderIcon'
import { useAppSettings } from './AppSettings'
import { useAccountLabel, useAccountNamesShown } from './accountNames'
import { workspaceVisible, onWorkspaceVisibility } from '../workspace/workspaceLifetime'
import { LoadingLine } from '@/components/loading-line'
import { onHostChanges } from '../workspace/hostChanges'

// One shared usage subscription per host; provider logins and reset times belong to that host.
const usageStores = new Map<string, ReturnType<typeof createUsageStore>>()
function createUsageStore(host: string) {
  let readings: UsageReading[] = []
  const listeners = new Set<() => void>()
  let stop: (() => void) | undefined
  const invoke = invokerFor(host)
  const publish = (next: UsageReading[]) => {
    readings = next
    listeners.forEach((listener) => listener())
  }
  return {
    snapshot: () => readings,
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (listeners.size === 1) {
        let disposed = false
        let refreshing = false
        const accept = (next: UsageReading[]) => {
          if (!disposed) publish(next)
        }
        const refresh = () => {
          if (!workspaceVisible() || document.visibilityState !== 'visible' || refreshing) return
          refreshing = true
          void invoke('usage.refresh')
            .then(accept, () => {})
            .finally(() => {
              refreshing = false
            })
        }
        void invoke('usage.get').then(accept, () => {})
        refresh()
        const offUsage = bridge.on('usage:changed', (next, from) => {
          if ((from ?? ownHostId()) === host) accept(next)
        })
        const offConnection = bridge.on('background:connection', ({ connected, resumed }, from) => {
          if (connected && !resumed && (from ?? ownHostId()) === host) refresh()
        })
        const offVisibility = onWorkspaceVisibility(refresh)
        const timer = window.setInterval(refresh, 5 * 60_000 + 5_000)
        window.addEventListener('focus', refresh)
        document.addEventListener('visibilitychange', refresh)
        stop = () => {
          disposed = true
          offUsage()
          offConnection()
          offVisibility()
          window.clearInterval(timer)
          window.removeEventListener('focus', refresh)
          document.removeEventListener('visibilitychange', refresh)
        }
      }
      return () => {
        listeners.delete(listener)
        if (!listeners.size) stop?.()
      }
    },
  }
}
export function useUsage(): UsageReading[] {
  useLanguage()
  const host = useHost().id
  let store = usageStores.get(host)
  if (!store) {
    store = createUsageStore(host)
    usageStores.set(host, store)
  }
  return useSyncExternalStore(store.subscribe, store.snapshot)
}

/** Readings for every login of every provider; the shared copy above only holds the selected one. Reloads when usage or logins change. */
export function useAccountUsage(enabled = true): UsageReading[] {
  const { invoke, id: host } = useHost()
  const { on } = useHostRuntime()
  // The last reading draws at once in a composer that just mounted, then is corrected.
  const [all, setAll] = useState<UsageReading[]>(() => lastReading('account-usage', host) ?? [])
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const load = () => {
      void invoke('usage.accounts').then(
        (next) => {
          if (cancelled) return
          keepReading('account-usage', host, next)
          setAll(next)
        },
        () => {},
      )
    }
    load()
    // A login added, removed or signed into another account changes which rows exist before any new reading arrives.
    const offs = [onHostChanges(on, ['usage:changed', 'logins:changed', 'settings:changed'], load)]
    return () => {
      cancelled = true
      for (const off of offs) off()
    }
  }, [enabled, host, invoke, on])
  return all
}

/**
 * Each login's sign-in email and whether it uses an API key, loaded while `enabled`, for naming logins without a label.
 * Read again when a login is signed in or given a key, or the list of logins changes, so every picker names it at once.
 */
export function useAccountLogins(enabled = true): Record<string, Record<string, AccountLogin>> {
  const { invoke, id: host } = useHost()
  const { on } = useHostRuntime()
  const [logins, setLogins] = useState<Record<string, Record<string, AccountLogin>>>(
    () => lastReading('account-logins', host) ?? {},
  )
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const load = () =>
      void invoke('providers.accountLogins').then(
        (next) => {
          if (cancelled) return
          keepReading('account-logins', host, next)
          setLogins(next)
        },
        () => {},
      )
    load()
    const offLogins = on('logins:changed', load)
    const offSettings = on('settings:changed', load)
    return () => {
      cancelled = true
      offLogins()
      offSettings()
    }
  }, [enabled, host, invoke, on])
  return logins
}

/** Readings older than this are shown with their age; providers only report while they run. */
const STALE_MS = 10 * 60_000

export type UsageTone = 'ok' | 'warn' | 'bad'
/** Provider order on screen: the two subscription providers first. */
const ORDER: AgentProvider[] = ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity']

export function windowLabel(reading: UsageReading, short = false, includeScope = true): string {
  const base =
    reading.window === 'five_hour'
      ? short
        ? t('5h')
        : t('5-hour')
      : reading.window === 'monthly'
        ? short
          ? t('mo')
          : t('Monthly')
        : reading.window === 'quota'
          ? t('Quota')
          : short
            ? t('wk')
            : t('Weekly')
  return includeScope && reading.scope ? `${reading.scope} ${short ? base : base.toLowerCase()}` : base
}

export function resetText(at: number | undefined, now = Date.now()): string | null {
  if (!at) return null
  const ms = at - now
  if (ms <= 0) return t('Reset time passed, waiting for an update')
  const minutes = Math.round(ms / 60_000)
  if (minutes < 60) return t('resets in {minutes}m', { minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('resets in {hours}h {minutes}m', { hours, minutes: minutes % 60 })
  return t('resets {date}', {
    date: new Date(at).toLocaleString(formatLocale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }),
  })
}

function ageText(at: number, now = Date.now()): string {
  const minutes = Math.round((now - at) / 60_000)
  return minutes < 1
    ? t('just now')
    : minutes < 60
      ? t('{minutes} min ago', { minutes })
      : minutes < 1440
        ? t('{hours} h ago', { hours: Math.round(minutes / 60) })
        : new Date(at).toLocaleDateString(formatLocale())
}

const toneText: Record<UsageTone, string> = { ok: 'text-muted-foreground', warn: 'text-need', bad: 'text-bad' }
export const toneBar: Record<UsageTone, string> = { ok: 'bg-brand', warn: 'bg-need', bad: 'bg-bad' }
const toneStroke: Record<UsageTone, string> = { ok: 'stroke-brand', warn: 'stroke-need', bad: 'stroke-bad' }

/** A 14px ring for status-bar meters: a faint track and a filled arc. */
function Ring({ percent, className }: { percent: number; className: string }) {
  const r = 5.5,
    c = 2 * Math.PI * r
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" className="size-3.5 fill-none stroke-[2.2]" aria-hidden="true">
      <circle cx="7" cy="7" r={r} className="stroke-foreground/14" />
      <circle
        cx="7"
        cy="7"
        r={r}
        className={cn('[stroke-linecap:round]', className)}
        strokeDasharray={`${(percent / 100) * c} ${c}`}
        transform="rotate(-90 7 7)"
      />
    </svg>
  )
}

export function usageStatusText(reading: UsageReading): string {
  return reading.source === 'notice'
    ? t('Limit reported, usage unavailable')
    : usagePercent(reading) === null
      ? t('Not reported')
      : reading.status === 'limited'
        ? t('Limit reached')
        : t('{0}% left', { '0': usageLeftPercent(reading)! })
}

/** One limit window of a login: how much is left, a bar of it, and when it resets or what to look at. */
function WindowMeter({ reading }: { reading: UsageReading }) {
  const window = planWindow(reading, useLanguage())
  const tone = window.tone === 'ok' ? 'text-foreground' : toneText[window.tone]
  return (
    <div className="min-w-0 py-1">
      <span className="sr-only">{window.label}</span>
      <div aria-hidden="true" className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-baseline gap-1.5 leading-[18px]">
          {window.left === null ? (
            window.missing && (
              <span className="min-w-0 truncate text-caption text-muted-foreground" title={window.missing}>
                {window.missing}
              </span>
            )
          ) : (
            <span className={cn('flex-none text-control font-semibold tabular-nums', tone)}>
              {window.left}%<span className="ml-1 text-caption font-normal text-muted-foreground">{t('left')}</span>
            </span>
          )}
          <span className="min-w-0 truncate text-caption text-muted-foreground" title={window.name}>
            {window.name}
          </span>
        </div>
        {window.left !== null && (
          <MarkedBar
            value={window.left}
            mark={window.mark}
            fillClassName={toneBar[window.tone]}
            title={window.markText ?? undefined}
          />
        )}
        <span
          className={cn(
            'text-micro leading-4',
            window.noteTone === 'quiet' ? 'text-muted-foreground' : toneText[window.noteTone],
          )}
        >
          {window.note}
        </span>
      </div>
    </div>
  )
}

/** Every limit of a login, grouped by plan with shortest window first, for a hover over a single headline. */
export const limitLines = (readings: readonly UsageReading[]): string =>
  groupReadingsByPlan(readings)
    .flatMap((group) => group.readings)
    .map((reading) =>
      [windowLabel(reading), usageStatusText(reading), resetText(reading.resetsAt)].filter(Boolean).join(' · '),
    )
    .join('\n')

type HostLogins = SharedHostLogins & { logins: Record<string, Record<string, AccountLogin>> }

/** The logins and readings of every connected host, or of the ones in `only`, read while `open`. */
function useHostLogins(open: boolean, only?: readonly string[]): HostLogins[] | null {
  const computers = useComputers()
  const [hosts, setHosts] = useState<HostLogins[] | null>(null)
  const list = (computers?.computers ?? []).filter(
    (computer) => computer.status === 'connected' && (!only || only.includes(computer.id)),
  )
  const key = list.map((computer) => computer.id).join(',')
  useEffect(() => {
    if (!open) return
    let live = true
    const load = () =>
      void Promise.all(
        list.map(async (computer) => {
          const [readings, emails, logins, settings] = await Promise.all([
            // A host that cannot list every login still reports the ones in use.
            invokeOn(computer.id, 'usage.accounts')
              .catch(() => invokeOn(computer.id, 'usage.get'))
              .catch(() => [] as UsageReading[]),
            invokeOn(computer.id, 'providers.accountEmails').catch(() => ({})),
            invokeOn(computer.id, 'providers.accountLogins').catch(() => ({})),
            invokeOn(computer.id, 'settings.app.get').catch(() => null),
          ])
          return {
            hostId: computer.id,
            host: computer.name,
            readings,
            emails,
            accountKeys: Object.fromEntries(
              Object.entries(logins).map(([provider, byId]) => [
                provider,
                Object.fromEntries(
                  Object.entries(byId).flatMap(([id, login]) => (login.accountKey ? [[id, login.accountKey]] : [])),
                ),
              ]),
            ),
            logins,
            config: settings?.providerBinaries,
          }
        }),
      ).then((next) => live && setHosts(next))
    load()
    const changed = (_: unknown, from?: string) => {
      if (list.some((computer) => computer.id === (from ?? ownHostId()))) load()
    }
    const offs = [
      bridge.on('usage:changed', changed),
      bridge.on('logins:changed', changed),
      bridge.on('settings:changed', changed),
    ]
    return () => {
      live = false
      for (const off of offs) off()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the connected host ids
  }, [open, key])
  return hosts
}

/** One login seen across hosts, named for the dialog. */
type LoginRow = SharedLoginRow & { name: string; badge: Badge }

/** Where a provider shows plan usage itself, for the providers Ramu learns about only at a limit. */
const OWN_USAGE_PAGE: Partial<Record<AgentProvider, string>> = { cursor: 'https://grok.com/dashboard/usage' }

/**
 * One provider's logins as rows of a single panel: the login on the left, its windows on the right in the columns all
 * the rows share, so the bars line up down the panel. In a narrow place, such as a hover card, the login stands above
 * its windows. A login signed in on several hosts shows once, since its quota is the same wherever it runs.
 */
function ProviderLogins({
  provider,
  rows,
  chosen,
  multiHost,
}: {
  provider: AgentProvider
  rows: (LoginRow & { chosen: boolean })[]
  /** The provider was chosen: its section leads the list and says so. */
  chosen: boolean
  multiHost: boolean
}) {
  const language = useLanguage()
  const count = loginCount(rows, language)
  const columns = planColumns(rows)
  return (
    <section className="@container flex min-w-0 flex-col gap-2" aria-label={providerName(provider)}>
      <header className="flex min-w-0 items-center gap-2">
        <ProviderIcon provider={provider} size={16} />
        <h3 className="m-0 text-control font-semibold">{providerName(provider)}</h3>
        {chosen && !rows.some((row) => row.chosen) && <span className="text-caption text-brand">{t('Selected')}</span>}
        {count && <span className="ml-auto text-caption text-muted-foreground">{count}</span>}
      </header>
      <ul className="m-0 flex list-none flex-col divide-y divide-line rounded-(--radius-m) bg-fill p-0">
        {rows.map((row) => {
          const mark = loginMark(row)
          const line = loginLine(row, { own: ownHostId(), hosts: multiHost, language })
          const stale = row.readings.length > 0 && Date.now() - row.newest > STALE_MS
          return (
            <li
              key={row.email ?? `${row.places[0]?.hostId}/${row.places[0]?.accountId}`}
              className="grid grid-cols-1 items-start gap-x-6 gap-y-2 px-3 py-2 @[640px]:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] @[640px]:px-4"
            >
              <div className="flex min-w-0 items-start gap-2">
                {rows.length > 1 && (
                  <span className="mt-px flex flex-none">
                    <LoginBadge badge={row.badge} size={16} />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-baseline gap-2 leading-[18px]">
                    <span className="truncate text-control" title={row.name}>
                      {row.name}
                    </span>
                    {mark && <span className="flex-none text-caption text-brand">{t(mark)}</span>}
                  </div>
                  {(line || stale) && (
                    <div className="mt-0.5 flex min-w-0 flex-wrap gap-x-2 text-caption leading-4 text-muted-foreground">
                      {line && (
                        <span className="max-w-full truncate" title={line.all}>
                          <span aria-hidden={line.more ? true : undefined}>{line.text}</span>
                          {line.more > 0 && <span className="sr-only">{line.all}</span>}
                        </span>
                      )}
                      {stale && (
                        <span className="text-need" title={t('Refreshes when this provider next runs.')}>
                          {t('Updated')} {ageText(row.newest)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              {row.readings.length ? (
                // As many columns as have room, the same in every row; the rest go to a second line of the row, whose
                // height comes from its windows, so a line of empty places takes none.
                <div
                  className="-my-1 grid min-w-0 grid-cols-2 gap-x-5 @[640px]:grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]"
                  style={{ maxWidth: `${Math.max(2, columns.length) * 20}rem` }}
                >
                  {planCells(row.readings, columns).map((reading, index) =>
                    reading ? (
                      <WindowMeter key={columns[index]} reading={reading} />
                    ) : (
                      <span key={columns[index]} aria-hidden="true" />
                    ),
                  )}
                </div>
              ) : usageOnlyAtLimit(provider) ? (
                <span className="flex flex-wrap items-center gap-x-2 self-center text-caption text-muted-foreground">
                  {t('{0} shares usage only with its own app. A limit shows here when one is reached.', {
                    0: providerName(provider),
                  })}
                  {OWN_USAGE_PAGE[provider] && (
                    <InlineLink
                      href={OWN_USAGE_PAGE[provider]}
                      onClick={(event) => {
                        event.preventDefault()
                        void ramu.invoke('app.openExternal', OWN_USAGE_PAGE[provider]!).catch(() => {})
                      }}
                    >
                      {t('Open {0} usage', { 0: providerName(provider) })}
                    </InlineLink>
                  )}
                </span>
              ) : (
                <span className="self-center text-caption text-muted-foreground">
                  {t('No usage yet. It appears after this login runs again.')}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/**
 * Plan usage for every login on every connected host: one section per provider, one row per login with all its
 * windows.
 */
export function usePlanLimits(enabled: boolean) {
  const host = useHost()
  const { preferences } = useAppSettings()
  const hosts = useHostLogins(enabled)
  const reveal = useAccountNamesShown('usage')
  const label = useAccountLabel('usage')
  const multiHost = (hosts?.length ?? 0) > 1
  // The host being worked on follows the settings open here, which can be newer than the copy it last answered with.
  const known = hosts?.map((entry) =>
    entry.hostId === host.id ? { ...entry, config: preferences.providerBinaries } : entry,
  )
  const own = ownHostId()
  // Read from this computer's side whichever host is on screen, as Resources is: the same logins, under the same
  // names and in the same order.
  const rows = known ? loginRows(known, own) : []
  const sections = ORDER.flatMap((provider) => {
    // A provider turned off here still shows when another host has it on.
    if (!known?.some((entry) => providerEnabled(entry.config, provider))) return []
    const named: LoginRow[] = providerLoginRows(rows, provider).map((row) => {
      // Named by this host's own label when it is signed in here, otherwise by email or where it is signed in.
      const source = known!.find((entry) => entry.hostId === row.namedBy.hostId)
      const login = source?.logins[provider]?.[row.namedBy.accountId]
      return {
        ...row,
        // A host with a single login of the provider names it by the provider alone, as everywhere else.
        name:
          label(
            provider,
            row.namedBy.accountId,
            // The host that names it may not know the email another host signed in with the same account does, so
            // the row's own email stands in: the name is then the same whichever host is on screen.
            login?.email || !row.email ? login : { ...login, email: row.email },
            source?.config,
          ) ?? providerName(provider),
        badge: loginBadge(source?.config, provider, row.namedBy.accountId, login, reveal),
      }
    })
    return named.length ? [{ provider, rows: named }] : []
  })
  return { hosts, sections, multiHost, reveal }
}

/**
 * The plan limits `usePlanLimits` read, every plan, or what stands in for them while reading or before any provider
 * ran. A chosen provider or login leads the list and is marked; the others follow it.
 */
export function PlanLimitList({
  limits,
  chosen,
}: {
  limits: ReturnType<typeof usePlanLimits>
  chosen?: ChosenPlan | null
}) {
  useLanguage()
  // A first reading only: once read, the limits stay on screen while they are read again.
  if (!limits.hosts) return <LoadingLine label={t('Reading usage…')} className="p-0" />
  if (!limits.sections.length)
    return (
      <p className="m-0 text-caption text-muted-foreground">
        {t('No usage reported yet. It appears once a signed-in login runs.')}{' '}
        <InlineLink
          href="#providers"
          onClick={(event) => {
            event.preventDefault()
            window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'providers' } }))
          }}
        >
          {t('Open Providers')}
        </InlineLink>
      </p>
    )
  return (
    <>
      {chosenFirst(limits.sections, chosen).map((section) => (
        <ProviderLogins key={section.provider} {...section} multiHost={limits.multiHost} />
      ))}
    </>
  )
}

/** Usage for providers that are turned on; a turned-off provider shows no meter. */
export function useVisibleUsage(): UsageReading[] {
  const { preferences } = useAppSettings()
  return useUsage().filter((reading) => providerEnabled(preferences.providerBinaries, reading.provider))
}

/** How soon a limited window comes back, as short as the status bar allows: `45m`, `3h`, `2d`. */
function backIn(at: number | undefined, now = Date.now()): string | null {
  if (!at || at <= now) return null
  const minutes = Math.max(1, Math.round((at - now) / 60_000))
  return minutes < 60
    ? `${minutes}m`
    : minutes < 2880
      ? `${Math.round(minutes / 60)}h`
      : `${Math.round(minutes / 1440)}d`
}

/** Gap between two bars of the meter, in px: the button's `gap-3`. */
const BAR_GAP = 12

/**
 * Plan usage at the start of the status bar, on every page: one bar for each login a message box on screen uses and one
 * for every other signed-in provider, filled with what is left of its limit, or when a login at its limit comes back.
 * Bars that do not fit make room whole. A click opens Usage on every login's plan limits.
 */
export function UsageMeter() {
  useLanguage()
  const selected = useVisibleUsage()
  const shown = useShownModels()
  const { id: hostId } = useHost()
  const { preferences } = useAppSettings()
  const limits = useModelLimits()
  const read = useHostLogins(true, [hostId, ...shown.map((box) => box.hostId)]) ?? []
  const namesShown = useAccountNamesShown('picker')
  const nameLogin = useAccountLabel('picker')
  const config = preferences.providerBinaries
  const here = read.find((host) => host.hostId === hostId)
  const hosts: HostLogins[] = [
    // Its settings open here can be newer than the copy it answered with, and until it answers the logins it uses do.
    { ...(here ?? { hostId, host: '', readings: selected, emails: {}, accountKeys: {}, logins: {} }), config },
    ...read.filter((host) => host.hostId !== hostId),
  ]
  // In the same provider order everywhere (Claude, Codex, …), so each one stays in its place as usage changes.
  const bars = usageBars({ order: ORDER, shown, hosts, selected, limits })
  const acrossHosts = new Set(bars.flatMap((bar) => (bar.marked ? [bar.login!.hostId] : []))).size > 1
  const named = bars.map((bar) => {
    if (!bar.marked) return { ...bar, badge: null, name: providerName(bar.provider) }
    const { hostId: on, accountId } = bar.login!
    const host = hosts.find((entry) => entry.hostId === on)
    const login = host?.logins[bar.provider]?.[accountId]
    const words = [
      providerName(bar.provider),
      nameLogin(bar.provider, accountId, login, host?.config) ?? (namesShown ? login?.email : undefined),
      acrossHosts ? host?.host : undefined,
    ]
    return {
      ...bar,
      badge: loginBadge(host?.config, bar.provider, accountId, login, namesShown),
      name: words.filter(Boolean).join(' · '),
    }
  })
  const { ref, buttonRef, kept, tight } = useBarRoom(bars)
  const label = named.map(({ name, peak }) => `${name}: ${windowLabel(peak)} ${usageStatusText(peak)}`).join('; ')
  // It takes the bar's free room even with nothing to show, which keeps the rest of the status bar at the end.
  return (
    <div ref={ref} className="flex min-w-0 flex-1">
      {bars.length > 0 && (
        <Button
          ref={buttonRef}
          type="button"
          variant="ghost"
          className={`${STATUS_BUTTON_CLASS} relative gap-3`}
          aria-haspopup="dialog"
          aria-label={t('Plan usage. {0}', { '0': label })}
          onClick={() => showUsage('limits')}
        >
          {named.map(({ key, provider, peak, readings, badge, name }, index) => {
            const tone = usageTone(peak)
            const left = usageLeftPercent(peak)
            const pace = usagePace(peak)
            const back = peak.status === 'limited' ? backIn(peak.resetsAt) : null
            return (
              <span
                key={key}
                data-usage-bar=""
                className={cn(
                  'flex flex-none items-center gap-1.5',
                  // Still laid out, to know when there is room for it again.
                  kept[index] === false && 'invisible absolute',
                )}
                title={[name, limitLines(readings)].join('\n')}
              >
                <ProviderIcon provider={provider} size="calc(var(--font-caption) + 1px)" />
                {badge && <LoginBadge badge={badge} size={13} />}
                {!tight && (
                  <MarkedBar
                    inline
                    value={left ?? 0}
                    mark={pace ? pace.expectedLeftPercent : null}
                    fillClassName={toneBar[tone]}
                    className="w-12 bg-foreground/10"
                  />
                )}
                <span className={cn('tabular-nums', toneText[tone])}>
                  {back ??
                    (peak.status === 'limited' ? t('Limited') : left === null ? '–' : t('{0}% left', { 0: left }))}
                </span>
              </span>
            )
          })}
        </Button>
      )}
    </div>
  )
}

/** The graphic of a bar with the gap before it, in px: `w-12` and `gap-1.5`. */
const GRAPHIC_WIDTH = 54

/** Which of the meter's bars fit beside the rest of the status bar, measured again as either changes. */
function useBarRoom(bars: readonly UsageBarEntry[]) {
  const ref = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [fit, setFit] = useState<{ kept: boolean[]; tight: boolean }>({ kept: [], tight: false })
  const latest = useRef({ bars, tight: fit.tight })
  latest.current = { bars, tight: fit.tight }
  const measure = useCallback(() => {
    const button = buttonRef.current
    if (!ref.current?.clientWidth || !button) return
    const { bars: entries, tight } = latest.current
    const drawn = [...button.querySelectorAll<HTMLElement>('[data-usage-bar]')]
    if (drawn.length !== entries.length) return
    const style = getComputedStyle(button)
    const next = barsWithRoom(
      entries.map((bar, index) => ({
        width: drawn[index]!.offsetWidth + (tight ? GRAPHIC_WIDTH : 0),
        onScreen: bar.login !== null,
      })),
      ref.current.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0),
      BAR_GAP,
    )
    setFit((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next))
  }, [])
  useLayoutEffect(measure)
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [measure])
  return { ref, buttonRef, ...fit }
}

/** The chat's latest context reading, kept current as the host reports new ones. */
export function useContextUsage(sessionId: string): ContextUsage | null {
  const { invoke, id: hostId } = useHost()
  const { on } = useHostRuntime()
  const scope = `${hostId}:${sessionId}`
  const [context, setContext] = useState<ContextUsage | null>(() => lastReading('context', scope) ?? null)
  useEffect(() => {
    let cancelled = false
    const show = (value: ContextUsage | null) => {
      keepReading('context', scope, value)
      setContext(value)
    }
    setContext(lastReading<ContextUsage | null>('context', scope) ?? null)
    void invoke('agent.context', sessionId).then(
      (value) => {
        if (!cancelled) show(value)
      },
      () => {},
    )
    const off = on('context:changed', (event) => {
      if (event.sessionId === sessionId) show(event.context)
    })
    return () => {
      cancelled = true
      off()
    }
  }, [sessionId, scope, invoke, on])
  return context
}

/**
 * What the chat's thread used over its finished turns, read again whenever `lastTurn` (its latest result) changes, so a
 * turn that ends adds its share; null until its host reports tokens, or when the host predates the figure.
 */
export function useThreadCost(sessionId: string, lastTurn: unknown): ThreadCost | null {
  const { invoke, id: hostId } = useHost()
  const scope = `${hostId}:${sessionId}`
  const [cost, setCost] = useState<ThreadCost | null>(() => lastReading('thread-cost', scope) ?? null)
  useEffect(() => {
    let cancelled = false
    setCost(lastReading<ThreadCost | null>('thread-cost', scope) ?? null)
    void invoke('usage.thread', sessionId).then(
      (value) => {
        if (cancelled) return
        keepReading('thread-cost', scope, value)
        setCost(value)
      },
      () => {},
    )
    return () => {
      cancelled = true
    }
  }, [sessionId, scope, invoke, lastTurn])
  return cost
}

/** The thread's cost and tokens as one quiet line, in the device's currency: "Rp 6.900 est. · 1.2M tokens". */
export function useThreadCostLine(cost: ThreadCost | null) {
  const currency = useCurrency(useHost().id)
  const shown = useThreadCostShown()
  if (!cost || !shown) return null
  const words = threadCostWords(cost, currency.local)
  return { line: t(words.line.key, words.line.values), hint: t(words.hint) }
}

export function ThreadCostLine({ cost, className }: { cost: ThreadCost | null; className?: string }) {
  useLanguage()
  const words = useThreadCostLine(cost)
  if (!words) return null
  return (
    <span
      className={cn(
        'thread-cost shrink-0 cursor-default px-1 text-caption whitespace-nowrap text-muted-foreground tabular-nums',
        className,
      )}
      title={words.hint}
      aria-label={t('This thread used {0}. {1}', { 0: words.line, 1: words.hint })}
      role="note"
    >
      {words.line}
    </span>
  )
}

/** How full the chat's context window is: a small ring and percentage in the composer. Claude and Codex both report it. */
export function ContextMeter({ context }: { context: ContextUsage | null }) {
  useLanguage()
  if (!context) return null
  const tone: UsageTone = context.percent >= 95 ? 'bad' : context.percent >= 80 ? 'warn' : 'ok'
  const k = (n: number) => (n >= 1_000_000 ? `${Math.round(n / 100_000) / 10}M` : `${Math.round(n / 1000)}k`)
  return (
    <span
      className={cn(
        'ml-0.5 inline-flex cursor-default items-center gap-[5px] px-1 text-caption tabular-nums',
        tone === 'ok' ? 'text-muted-foreground' : toneText[tone],
      )}
      role="img"
      aria-label={t('Context {0}% full, {1} of {2} tokens used', {
        '0': context.percent,
        '1': context.used.toLocaleString(),
        '2': context.max.toLocaleString(),
      })}
      title={t('Context window: {0} of {1} tokens used{2}', {
        '0': k(context.used),
        '1': k(context.max),
        '2': tone === 'ok' ? '' : t('. Compaction happens automatically when it fills.'),
      })}
    >
      <Ring percent={context.percent} className={tone === 'ok' ? 'stroke-soft' : toneStroke[tone]} />
      <span>{context.percent}%</span>
    </span>
  )
}
