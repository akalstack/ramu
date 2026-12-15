import { useEffect, useMemo, useState } from 'react'
import { cn } from 'cn'
import type { AgentProvider, ProviderCatalog } from '@ramu/shared/types'
import { planName, providerName } from '@ramu/shared/providers/providers'
import { modelLabel } from '@ramu/shared/providers/modelLabel'
import {
  assumesStandardSeat,
  ALL_COSTS,
  costAccounts,
  costSummary,
  dayRange,
  defaultSelectedDay,
  filterCostReports,
  formatMoney,
  modelTitle,
  OWN_WORK_LABELS,
  providerChartColor,
  type CostFilter,
  type CostReport,
  type CostSummary,
} from '@ramu/shared/usageCost'
import { ChevronDown, Gauge, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { deviceStorage } from '../deviceStorage'
import { useCurrency, type Currency } from './currency'
import { USAGE_VIEW_KEY } from './showUsage'
import { Menu } from '../Menu'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { PageHeader } from '@/components/page-header'
import { LoadingLine } from '@/components/loading-line'
import { MarkedBar } from '@/components/meter'
import { SettingsGroupTitle } from '@/components/settings-row'
import { t, useLanguage, formatLocale } from '../i18n'
import { useResolvedAppearance } from '../appearance'
import { invokeOn } from '../ipc'
import { ProviderIcon } from '../models/ProviderIcon'
import { useComputers } from '../workspace/computers'
import { PlanLimitList, usePlanLimits } from '../settings/Usage'
import { AccountNamesToggle } from '../settings/accountNames'
import { ownHostId } from '../hosts'
import { eventsOf, onHostChanges } from '../workspace/hostChanges'

const RANGES = [1, 7, 30, 90] as const
type Range = (typeof RANGES)[number]

export const money = (value: number, small = false, currency = 'USD') =>
  formatMoney(value, currency, formatLocale(), small)
const compact = (value: number) =>
  new Intl.NumberFormat(formatLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(value)
const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)
/** A share as text: a part too small to round to 1% still reads as there. */
const shareText = (part: number, whole: number) =>
  part > 0 && share(part, whole) < 1 ? '<1%' : `${share(part, whole)}%`

/** Every connected host's report for the same days; a host that could not be read is named, never counted as zero. */
function useCostReports(days: Range) {
  const computers = useComputers()
  const hosts = (computers?.computers ?? []).filter((computer) => computer.status !== 'rejected')
  const key = `${days}|${hosts.map((computer) => `${computer.id}:${computer.status}`).join(',')}`
  const [state, setState] = useState<{
    key: string
    reports: { hostId: string; name: string; report: CostReport }[]
    missing: string[]
    catalogs: ProviderCatalog[]
  } | null>(null)
  const [spent, setSpent] = useState(0)
  const connected = hosts.flatMap((computer) => (computer.status === 'connected' ? [computer.id] : [])).join(',')
  useEffect(() => {
    // A turn that ends has added to what was spent; several ending together are read once.
    let timer: ReturnType<typeof setTimeout> | undefined
    const again = () => {
      clearTimeout(timer)
      timer = setTimeout(() => setSpent((value) => value + 1), 500)
    }
    const offs = connected.split(',').flatMap((host) => {
      if (!host) return []
      const on = eventsOf(host)
      return [
        on('agent:event', ({ event }) => {
          if (event.kind === 'result') again()
        }),
        onHostChanges(on, [], again),
      ]
    })
    return () => {
      clearTimeout(timer)
      offs.forEach((off) => off())
    }
  }, [connected])
  useEffect(() => {
    let live = true
    void Promise.all(
      hosts.map(async (computer) => ({
        hostId: computer.id,
        name: computer.name,
        report:
          computer.status === 'connected' ? await invokeOn(computer.id, 'usage.costs', days).catch(() => null) : null,
        catalogs:
          computer.status === 'connected'
            ? await invokeOn(computer.id, 'agent.catalog').catch(() => [] as ProviderCatalog[])
            : [],
      })),
    ).then((read) => {
      if (!live) return
      setState({
        key,
        reports: read.flatMap((entry) =>
          entry.report ? [{ hostId: entry.hostId, name: entry.name, report: entry.report }] : [],
        ),
        missing: read.filter((entry) => !entry.report).map((entry) => entry.name),
        catalogs: read.flatMap((entry) => entry.catalogs),
      })
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the range, the hosts and their connection state
  }, [key, spent])
  // Keeps the last reading while another period or host loads, so the page changes in place instead of blanking.
  return state
}

const VIEW_KEY = USAGE_VIEW_KEY

const TABS = ['limits', 'cost'] as const
type UsageTab = (typeof TABS)[number]

interface UsageView {
  /** Plan limits now, or what the work cost over a period. */
  tab: UsageTab
  days: Range
  filter: CostFilter
  /** One host's work only; null adds every connected host. */
  host: string | null
}

function readView(): UsageView {
  try {
    const saved = JSON.parse(deviceStorage.getItem(VIEW_KEY) ?? 'null') as Partial<UsageView> | null
    return {
      tab: TABS.find((tab) => tab === saved?.tab) ?? 'limits',
      days: RANGES.find((range) => range === saved?.days) ?? 30,
      filter: saved?.filter ?? ALL_COSTS,
      host: saved?.host ?? null,
    }
  } catch {
    return { tab: 'limits', days: 30, filter: ALL_COSTS, host: null }
  }
}

/**
 * What the Usage section reads and remembers on this device: the tab, period, account and host, every connected host's
 * cost reports and every login's plan limits. The list and the center share one reading.
 */
export function useCostView() {
  const [view, setView] = useState(readView)
  const change = (patch: Partial<UsageView>) =>
    setView((current) => {
      const next = { ...current, ...patch }
      deviceStorage.setItem(VIEW_KEY, JSON.stringify(next))
      return next
    })
  const read = useCostReports(view.days)
  const computers = useComputers()
  const limits = usePlanLimits(true)
  const currency = useCurrency(computers?.computers.find((computer) => computer.status === 'connected')?.id ?? null)
  const hostReports = useMemo(
    () =>
      (read?.reports ?? []).filter((entry) => !view.host || entry.hostId === view.host).map((entry) => entry.report),
    [read, view.host],
  )
  const accounts = useMemo(() => costAccounts(hostReports), [hostReports])
  // A filter for a login no longer in the period counts everything rather than showing an empty page.
  const filter =
    view.filter.provider &&
    (accounts.some(
      (account) =>
        account.provider === view.filter.provider &&
        (view.filter.accountId === null || account.accountId === view.filter.accountId),
    ) ||
      (view.filter.accountId === null && limits.sections.some((section) => section.provider === view.filter.provider)))
      ? view.filter
      : ALL_COSTS
  /** What the chosen period cost for one choice of logins, at API prices; null until the reports are read. */
  const costOf = (choice: CostFilter) => (read ? costSummary(filterCostReports(hostReports, choice)) : null)
  const summary = useMemo(
    () => (read ? costSummary(filterCostReports(hostReports, filter)) : null),
    [read, hostReports, filter],
  )
  return { view, change, read, limits, currency, accounts, filter, summary, costOf }
}
export type CostView = ReturnType<typeof useCostView>

/**
 * The Usage section's center: how much of each plan's limits is left now, and what agents' work cost over a period: the
 * plans' work valued at API prices beside what API keys were billed, how much each subscription saved, and where the
 * tokens went. The account is chosen in the section's list; the period and host here.
 */
export function CostPage({ usage, onClose }: { usage: CostView; onClose?: () => void }) {
  useLanguage()
  const { view, change, read, limits, currency, filter, summary } = usage
  const { days } = view
  const name = (provider: AgentProvider, model: string) => {
    if (!model) return t('Default model')
    const known = read?.catalogs
      .find((catalog) => catalog.provider === provider)
      ?.models.find((entry) => entry.id === model)
    return known ? modelLabel(known).name : modelTitle(model)
  }
  const hostChoices = read?.reports ?? []
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Which view is a header control, so either one is a click away wherever the page is scrolled. */}
      <PageHeader
        title={
          <>
            <Gauge size={16} className="flex-none text-(--text-3)" aria-hidden="true" />
            <h1 className="m-0 text-control font-semibold text-foreground">{t('Usage')}</h1>
            <SegmentedControl
              aria-label={t('Usage')}
              className="ml-3"
              value={[view.tab]}
              onValueChange={(values) => {
                const next = TABS.find((tab) => tab === values[0])
                if (next) change({ tab: next })
              }}
            >
              <SegmentedItem value="limits">{t('Plan limits')}</SegmentedItem>
              <SegmentedItem value="cost">{t('Cost & tokens')}</SegmentedItem>
            </SegmentedControl>
          </>
        }
        actions={
          <>
            <AccountNamesToggle place="usage" />
            {onClose && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="flex-none justify-center"
                aria-label={t('Close Usage')}
                onClick={onClose}
              >
                <X size={16} />
              </Button>
            )}
          </>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto scroll-fade-y">
        <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-6 px-8 pt-5 pb-10">
          {view.tab === 'limits' ? (
            <section aria-label={t('Plan limits')} className="flex flex-col gap-5">
              <h2 className="m-0 text-control font-semibold text-foreground">{t('Plan limits now')}</h2>
              {/* Every plan, with the provider or login chosen in the list first and marked. */}
              <PlanLimitList
                limits={limits}
                chosen={filter.provider ? { provider: filter.provider, accountId: filter.accountId } : null}
              />
              <p className="m-0 flex items-center gap-2 text-caption text-muted-foreground">
                <span className="min-w-0 flex-1">
                  {t('Fallback continues the thread when a usage limit is reached.')}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="flex-none"
                  onClick={() => {
                    onClose?.()
                    window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'models' } }))
                  }}
                >
                  {t('Fallback settings')}
                </Button>
              </p>
            </section>
          ) : (
            <section aria-label={t('Cost & tokens')} className="flex flex-col gap-7">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="m-0 mr-auto text-control font-semibold text-foreground">{t('Cost & tokens')}</h2>
                <SegmentedControl
                  size="sm"
                  aria-label={t('Period')}
                  value={[String(days)]}
                  onValueChange={(values) => {
                    const next = RANGES.find((range) => String(range) === values[0])
                    if (next) change({ days: next })
                  }}
                >
                  {RANGES.map((range) => (
                    <SegmentedItem key={range} value={String(range)} className="px-2.5">
                      {range === 1 ? t('Today') : t('{0} days', { 0: range })}
                    </SegmentedItem>
                  ))}
                </SegmentedControl>
                {hostChoices.length > 1 && (
                  <FilterMenu
                    label={t('Host')}
                    value={view.host}
                    options={[
                      { value: null, label: t('All hosts') },
                      ...hostChoices.map((entry) => ({
                        value: entry.hostId,
                        label: entry.hostId === ownHostId() ? t('This computer') : entry.name,
                      })),
                    ]}
                    onChange={(host) => change({ host })}
                  />
                )}
                <CurrencyMenu currency={currency} />
              </div>
              <p className="-mt-4 mb-0 text-caption text-muted-foreground">
                {t(
                  'What agents and Ramu’s own work used, what it would cost at API prices, and what API keys were really billed.',
                )}
              </p>
              {!summary ? (
                // A first reading only: another period or host keeps the last one on screen while it loads.
                <LoadingLine label={t('Reading usage…')} className="p-0" />
              ) : !summary.turns ? (
                <p className="m-0 text-caption text-muted-foreground">
                  {filter.provider || view.host
                    ? t('No finished turns for this choice in this period.')
                    : t('No finished turns in this period yet. Cost appears once agents run.')}
                </p>
              ) : (
                <>
                  <Totals summary={summary} currency={currency} />
                  {/* Two balanced columns: daily cost and models on the wider left, plans, tokens and Ramu's own work
                    beside them; one column on a narrow window. */}
                  <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] items-start gap-x-10 gap-y-8 max-[900px]:grid-cols-1">
                    <div className="flex min-w-0 flex-col gap-8">
                      {days > 1 && <DailyCost summary={summary} currency={currency} />}
                      <ByModel summary={summary} name={name} currency={currency} />
                    </div>
                    <div className="flex min-w-0 flex-col gap-8">
                      <Plans summary={summary} currency={currency} reveal={limits.reveal} />
                      <Tokens summary={summary} />
                      {summary.own.turns > 0 && <ByWork summary={summary} currency={currency} />}
                    </div>
                  </div>
                  <Notes summary={summary} missing={read?.missing ?? []} />
                </>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

/** A compact menu that narrows the page: its label says what is chosen. */
function FilterMenu<V extends string | null>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: V
  options: { value: V; label: string; icon?: React.ReactNode; heading?: string }[]
  onChange: (value: V) => void
}) {
  const chosen = options.find((option) => option.value === value) ?? options[0]!
  return (
    <Menu
      label={label}
      align="end"
      className="ghost flex h-7 max-w-[220px] flex-none items-center gap-1 rounded-(--radius-s) bg-fill px-2.5 text-[length:var(--font-caption)] text-muted-foreground hover:bg-fill-hover hover:text-foreground"
      icon={
        <>
          {chosen.icon}
          <span className="truncate">{chosen.label}</span>
          <ChevronDown size={12} aria-hidden="true" />
        </>
      }
      menuClassName="max-h-[360px] overflow-y-auto"
      items={options.flatMap((option, index) => [
        ...(option.heading ? [{ key: `h-${index}`, heading: option.heading }] : []),
        {
          key: String(option.value ?? 'all') + index,
          label: (
            <span className="flex min-w-0 items-center gap-2">
              {option.icon}
              <span className="truncate">{option.label}</span>
            </span>
          ),
          selected: option.value === value,
          onSelect: () => onChange(option.value),
        },
      ])}
    />
  )
}

/** The second currency: every currency the rates cover, US dollars first meaning none. */
function CurrencyMenu({ currency }: { currency: Currency }) {
  const codes = Object.keys(currency.rates?.rates ?? {})
    .filter((code) => code !== 'USD')
    .sort()
  if (!codes.length) return null
  const label = currency.currency === 'USD' ? t('USD only') : t('USD + {0}', { 0: currency.currency })
  return (
    <Menu
      label={t('Also show cost in')}
      align="end"
      className="ghost flex h-7 flex-none items-center gap-1 rounded-(--radius-s) bg-fill px-2.5 text-[length:var(--font-caption)] text-muted-foreground hover:bg-fill-hover hover:text-foreground"
      icon={
        <>
          <span>{label}</span>
          <ChevronDown size={12} aria-hidden="true" />
        </>
      }
      menuClassName="max-h-[360px] overflow-y-auto"
      items={[
        { key: 'heading', heading: t('Also show cost in') },
        {
          key: 'USD',
          label: t('Nothing else'),
          selected: currency.currency === 'USD',
          onSelect: () => currency.choose('USD'),
        },
        { key: 'sep', separator: true },
        ...codes.map((code) => ({
          key: code,
          label: code,
          selected: currency.currency === code,
          onSelect: () => currency.choose(code),
        })),
      ]}
    />
  )
}

function Totals({ summary, currency }: { summary: CostSummary; currency: Currency }) {
  const multiple = summary.plansUsd > 0 ? (summary.savedUsd + summary.plansUsd) / summary.plansUsd : null
  const cells = [
    summary.plans.length > 0 && {
      label: t('Saved with plans'),
      value: money(summary.savedUsd),
      tone: summary.savedUsd >= 0 ? 'text-ok' : 'text-need',
      extra: multiple !== null ? `${multiple.toFixed(1)}×` : null,
      foot: t('Plan work at API prices, minus the plans'),
      local: currency.local(summary.savedUsd),
    },
    {
      label: t('Value at API prices'),
      value: money(summary.estimatedUsd),
      foot: t('Estimated from tokens'),
      local: currency.local(summary.estimatedUsd),
    },
    {
      label: t('Billed to API keys'),
      value: money(summary.billedUsd),
      foot: t('Reported by the provider'),
      local: currency.local(summary.billedUsd),
    },
    summary.plans.length > 0 && {
      label: t('Plans'),
      value: money(summary.plansUsd),
      foot: t('{0} subscriptions, for this period', { 0: summary.plans.length }),
      local: currency.local(summary.plansUsd),
    },
  ].filter((cell) => !!cell)
  return (
    <div
      className="grid gap-3 max-[760px]:grid-cols-2!"
      style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}
    >
      {cells.map((cell) => (
        <div key={cell.label} className="rounded-(--radius-m) bg-fill px-4 py-3.5">
          <div className="text-caption text-muted-foreground">{cell.label}</div>
          <div className={cn('mt-1 text-[26px] font-semibold tabular-nums tracking-tight', cell.tone)}>
            {cell.value}
            {cell.extra && <span className="ml-1.5 text-control font-medium">{cell.extra}</span>}
          </div>
          {cell.local && <div className="text-control tabular-nums text-muted-foreground">{cell.local}</div>}
          <div className="mt-0.5 text-caption text-muted-foreground">{cell.foot}</div>
        </div>
      ))}
    </div>
  )
}

/** A round top for the chart's scale: 1, 2 or 5 times a power of ten above the largest day. */
function scaleTop(max: number) {
  if (max <= 0) return 1
  const power = 10 ** Math.floor(Math.log10(max))
  return [1, 2, 5, 10].map((step) => step * power).find((top) => top >= max)!
}

type DailyChartMode = 'provider' | 'billing'

function DailyCost({ summary, currency }: { summary: CostSummary; currency: Currency }) {
  const dark = useResolvedAppearance() === 'dark'
  const [hover, setHover] = useState<number | null>(null)
  const [chartMode, setChartMode] = useState<DailyChartMode>('provider')
  const hasBilled = summary.billedUsd > 0
  const mode: DailyChartMode = hasBilled ? chartMode : 'provider'
  const top = scaleTop(Math.max(...summary.days.map((day) => day.billedUsd + day.estimatedUsd)))
  const activeIndex = hover !== null && hover < summary.days.length ? hover : defaultSelectedDay(summary.days)
  const shown = summary.days[activeIndex]
  const shownTotal = shown ? shown.estimatedUsd + shown.billedUsd : 0
  const shownLocal = shown ? currency.local(shownTotal) : null
  const planEstimatedTotal = summary.days.reduce((sum, day) => sum + day.estimatedUsd, 0)
  const date = (day: string, style: 'short' | 'long') =>
    new Date(`${day}T12:00:00`).toLocaleDateString(formatLocale(), {
      ...(style === 'long' ? { weekday: 'short' } : {}),
      month: 'short',
      day: 'numeric',
    })
  const ticks = [0, Math.floor((summary.days.length - 1) / 2), summary.days.length - 1]
  return (
    <section aria-label={t('Daily cost')}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <SettingsGroupTitle className="m-0 mr-auto flex-none text-control whitespace-nowrap text-foreground">
          {t('Daily cost')}
        </SettingsGroupTitle>
        {hasBilled && (
          <SegmentedControl
            size="sm"
            aria-label={t('Daily cost breakdown')}
            value={[mode]}
            onValueChange={(values) => {
              if (values[0] === 'provider' || values[0] === 'billing') setChartMode(values[0])
            }}
          >
            <SegmentedItem value="provider" className="px-2">
              {t('By provider')}
            </SegmentedItem>
            <SegmentedItem value="billing" className="px-2">
              {t('Billed & estimated')}
            </SegmentedItem>
          </SegmentedControl>
        )}
      </div>
      {shown && (
        <div className="mb-4 flex min-h-[38px] flex-col gap-1" aria-live="polite">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-caption text-muted-foreground tabular-nums">
            <span className="font-medium text-foreground">{date(shown.day, 'long')}</span>
            <span className="font-semibold text-foreground">
              {money(shownTotal)}
              {shownLocal ? ` (${shownLocal})` : ''}
            </span>
            <span>
              {shown.turns > 0
                ? t('{0} estimated, {1} billed, {2} turns', {
                    0: money(shown.estimatedUsd),
                    1: money(shown.billedUsd),
                    2: shown.turns,
                  })
                : t('No activity')}
            </span>
          </div>
          <div className="flex min-h-[16px] flex-wrap items-center gap-x-3.5 gap-y-1 text-caption tabular-nums">
            {shown.providers.map((entry) => {
              const billedTag =
                entry.billedUsd > 0
                  ? entry.estimatedUsd > 0
                    ? ` (${t('{0} billed', { 0: money(entry.billedUsd) })})`
                    : ` · ${t('Billed')}`
                  : ''
              return (
                <span key={entry.provider} className="inline-flex items-center gap-1.5">
                  <i
                    className="size-2 flex-none rounded-[2px]"
                    style={{ backgroundColor: providerChartColor(entry.provider, dark) }}
                  />
                  <span className="text-muted-foreground">{providerName(entry.provider)}</span>
                  <span className="text-foreground" title={currency.local(entry.totalUsd) ?? undefined}>
                    {money(entry.totalUsd)}
                  </span>
                  {billedTag && <span className="text-muted-foreground">{billedTag}</span>}
                </span>
              )
            })}
          </div>
        </div>
      )}
      <div className="mt-1 grid grid-cols-[44px_minmax(0,1fr)] gap-2">
        <div className="flex h-[180px] flex-col justify-between text-right text-[11px] text-muted-foreground tabular-nums">
          <span className="-mt-1.5">{money(top, true)}</span>
          <span>{money(top / 2, true)}</span>
          <span className="-mb-1.5">{money(0, true)}</span>
        </div>
        <div
          className="relative flex h-[180px] items-end gap-[3px] border-b border-line/60"
          onMouseLeave={() => setHover(null)}
        >
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-line/40" />
          {summary.days.map((day, index) => {
            const total = day.estimatedUsd + day.billedUsd
            const visibleProviders = day.providers.filter((entry) => entry.totalUsd > 0)
            const dimmed = hover !== null && hover !== index
            const providerSummary = visibleProviders
              .map((entry) => `${providerName(entry.provider)} ${money(entry.totalUsd)}`)
              .join(', ')
            return (
              <div
                key={day.day}
                role="img"
                tabIndex={0}
                className={cn(
                  'relative flex h-full min-w-0 flex-1 flex-col-reverse justify-start overflow-hidden rounded-t-[2px] outline-none transition-opacity duration-150 focus-visible:bg-hover',
                  hover === index && 'bg-hover/70',
                  dimmed ? 'opacity-45' : 'opacity-95',
                )}
                aria-label={
                  providerSummary
                    ? `${date(day.day, 'long')}: ${money(total)} (${providerSummary})`
                    : `${date(day.day, 'long')}: ${money(total)}`
                }
                onMouseEnter={() => setHover(index)}
                onFocus={() => setHover(index)}
                onBlur={() => setHover(null)}
              >
                {mode === 'provider' ? (
                  visibleProviders.map((entry, segmentIndex) => (
                    <span
                      key={entry.provider}
                      className={cn(
                        'block w-full min-h-[2px] transition-[height] duration-300 ease-out',
                        segmentIndex === visibleProviders.length - 1 && 'rounded-t-[2px]',
                      )}
                      style={{
                        height: `${(entry.totalUsd / top) * 100}%`,
                        backgroundColor: providerChartColor(entry.provider, dark),
                      }}
                    />
                  ))
                ) : (
                  <>
                    {day.billedUsd > 0 && (
                      <span
                        className={cn(
                          'block w-full min-h-[2px] bg-foreground transition-[height] duration-300 ease-out',
                          day.estimatedUsd <= 0 && 'rounded-t-[2px]',
                        )}
                        style={{ height: `${(day.billedUsd / top) * 100}%` }}
                      />
                    )}
                    {day.estimatedUsd > 0 && (
                      <span
                        className="block w-full min-h-[2px] rounded-t-[2px] bg-brand/75 transition-[height] duration-300 ease-out"
                        style={{ height: `${(day.estimatedUsd / top) * 100}%` }}
                      />
                    )}
                  </>
                )}
              </div>
            )
          })}
        </div>
        <span />
        <div className="flex justify-between text-[11px] text-muted-foreground">
          {ticks.map((index) => (
            <span key={index}>{summary.days[index] ? date(summary.days[index].day, 'short') : ''}</span>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-[52px] text-caption text-muted-foreground tabular-nums">
        {mode === 'provider' ? (
          summary.providers.map((entry) => (
            <span key={entry.provider} className="inline-flex items-center gap-1.5">
              <i
                className="size-2 flex-none rounded-[2px]"
                style={{ backgroundColor: providerChartColor(entry.provider, dark) }}
              />
              <span>{providerName(entry.provider)}</span>
              <span className="text-foreground" title={currency.local(entry.totalUsd) ?? undefined}>
                {money(entry.totalUsd)}
              </span>
            </span>
          ))
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5">
              <i className="size-2 flex-none rounded-[2px] bg-foreground" />
              <span>{t('Billed')}</span>
              <span className="text-foreground">{money(summary.billedUsd)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="size-2 flex-none rounded-[2px] bg-brand/75" />
              <span>{t('Estimated')}</span>
              <span className="text-foreground">{money(planEstimatedTotal)}</span>
            </span>
          </>
        )}
      </div>
    </section>
  )
}

function Plans({ summary, currency, reveal }: { summary: CostSummary; currency: Currency; reveal: boolean }) {
  // A login is named only beside another of its provider's, and only while names are shown here.
  const all = [...summary.plans, ...summary.unpricedPlans]
  const named = (plan: { provider: AgentProvider; name?: string | null }) =>
    reveal && all.filter((other) => other.provider === plan.provider).length > 1 ? plan.name : null
  return (
    <section aria-label={t('Plans')}>
      <div className="mb-2 flex items-baseline gap-3">
        <SettingsGroupTitle className="m-0 flex-none text-control whitespace-nowrap text-foreground">
          {t('Plans')}
        </SettingsGroupTitle>
        <span className="text-caption text-muted-foreground">
          {t('Work at API prices against each plan’s price for the days it was used')}
        </span>
      </div>
      {summary.plans.length ? (
        <>
          <div className="mt-3 flex flex-col gap-4">
            {summary.plans.map((plan) => {
              const multiple = plan.planUsd > 0 ? plan.valueUsd / plan.planUsd : 0
              const paid = plan.savedUsd >= 0
              // The bar runs to the larger of the two; the mark is the plan's price.
              const end = Math.max(plan.valueUsd, plan.planUsd)
              return (
                <div
                  key={`${plan.provider}:${plan.accountId}`}
                  className="grid grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2"
                >
                  <ProviderIcon provider={plan.provider} size={15} />
                  <div className="min-w-0">
                    <div className="truncate text-control">
                      {providerName(plan.provider)} {planName(plan.plan)}
                    </div>
                    <div className="truncate text-caption text-muted-foreground">
                      {[
                        named(plan),
                        dayRange(plan.from, plan.to, formatLocale()),
                        t('{0}/mo', { 0: money(plan.monthlyUsd) }),
                        assumesStandardSeat(plan.provider, plan.plan) ? t('Standard seat assumed') : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-control" title={currency.local(plan.valueUsd) ?? undefined}>
                      {money(plan.valueUsd)}
                    </div>
                    <div className={cn('text-caption', paid ? 'text-ok' : 'text-need')}>
                      {paid
                        ? t('Saved {0} · {1}×', { 0: money(plan.savedUsd), 1: multiple.toFixed(1) })
                        : t('{0} short · {1}×', { 0: money(-plan.savedUsd), 1: multiple.toFixed(1) })}
                    </div>
                  </div>
                  <MarkedBar
                    value={end > 0 ? (plan.valueUsd / end) * 100 : 0}
                    mark={end > 0 ? (plan.planUsd / end) * 100 : 0}
                    fillClassName={paid ? 'bg-ok' : 'bg-need'}
                    className="col-start-2 col-end-4 bg-fill"
                    markTitle={t('Plan price')}
                  />
                </div>
              )
            })}
          </div>
          <p className="mt-3 mb-0 text-caption text-muted-foreground">
            {t('The mark on each line is the plan’s price; past it, the plan has paid for itself.')}
          </p>
        </>
      ) : (
        !summary.unpricedPlans.length && (
          <p className="m-0 text-caption text-muted-foreground">
            {t('No subscription with a known price did work in this period.')}
          </p>
        )
      )}
      {/* Work on a plan with no known price is in the value at API prices but in no saving, so it is named here. */}
      {summary.unpricedPlans.length > 0 && (
        <div className="mt-4 flex flex-col gap-3">
          {summary.unpricedPlans.map((plan) => (
            <div
              key={`${plan.provider}:${plan.accountId}`}
              className="grid grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-x-3"
            >
              <ProviderIcon provider={plan.provider} size={15} />
              <div className="min-w-0">
                <div className="truncate text-control">
                  {providerName(plan.provider)} {plan.plan ? planName(plan.plan) : t('Subscription')}
                </div>
                <div className="truncate text-caption text-muted-foreground">
                  {[named(plan), t('No known plan price')].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="text-right text-control tabular-nums" title={currency.local(plan.valueUsd) ?? undefined}>
                {money(plan.valueUsd)}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function Tokens({ summary }: { summary: CostSummary }) {
  const { input, output, cacheRead, cacheWrite, unsplit } = summary.tokens
  const total = input + output + cacheRead + cacheWrite + unsplit
  const parts = [
    { label: t('Cache read'), value: cacheRead, color: 'bg-brand/45' },
    { label: t('New input'), value: input, color: 'bg-brand' },
    { label: t('Output'), value: output, color: 'bg-ok' },
    { label: t('Cache write'), value: cacheWrite, color: 'bg-need' },
    // Only turns from before the cache was recorded apart have any; most of it was read from the cache.
    ...(unsplit > 0
      ? [{ label: t('Input, cache not recorded'), value: unsplit, color: 'bg-muted-foreground/40' }]
      : []),
  ]
  return (
    <section aria-label={t('Tokens')}>
      <div className="mb-3 flex items-baseline gap-3">
        <SettingsGroupTitle className="m-0 flex-none text-control whitespace-nowrap text-foreground">
          {t('Tokens')}
        </SettingsGroupTitle>
        <span className="text-caption text-muted-foreground">
          {t('{0} in {1} turns', { 0: compact(total), 1: summary.turns })}
        </span>
      </div>
      <div className="mb-3 flex h-2 gap-0.5 overflow-hidden rounded-full">
        {parts
          .filter((part) => part.value > 0)
          .map((part) => (
            <span
              key={part.label}
              className={cn(part.color, 'transition-[width] duration-300 ease-out')}
              style={{ width: `${share(part.value, total)}%` }}
            />
          ))}
      </div>
      <div className="flex flex-col gap-2">
        {parts.map((part) => (
          <div
            key={part.label}
            className="grid grid-cols-[12px_minmax(0,1fr)_auto_44px] items-center gap-2 py-0.5 text-control"
          >
            <i className={cn('size-2 rounded-[2px]', part.color)} />
            <span>{part.label}</span>
            <span className="tabular-nums">{compact(part.value)}</span>
            <span className="text-right text-caption text-muted-foreground">{shareText(part.value, total)}</span>
          </div>
        ))}
      </div>
      {cacheRead > 0 && (
        <p className="mt-2 mb-0 text-caption text-muted-foreground">
          {t('Cache reads cost about a tenth of fresh input: most of the tokens, little of the cost.')}
        </p>
      )}
      {unsplit > 0 && (
        <p className="mt-2 mb-0 text-caption text-muted-foreground">
          {t(
            'Turns saved before Ramu recorded cache reads apart count all their input in one figure, valued at the cost the provider reported.',
          )}
        </p>
      )}
    </section>
  )
}

function ByModel({
  summary,
  name,
  currency,
}: {
  summary: CostSummary
  name: (provider: AgentProvider, model: string) => string
  currency: Currency
}) {
  const dark = useResolvedAppearance() === 'dark'
  const top = summary.models[0]?.estimatedUsd ?? 0
  const login = (entry: CostSummary['models'][number]) =>
    entry.logins
      .map((each) => (each.billed ? t('API key') : each.plan ? planName(each.plan) : t('Subscription')))
      .filter((each, index, all) => all.indexOf(each) === index)
      .join(', ')
  return (
    <section aria-label={t('By model')}>
      <div className="mb-2 flex items-baseline gap-3">
        <SettingsGroupTitle className="m-0 flex-none text-control whitespace-nowrap text-foreground">
          {t('By model')}
        </SettingsGroupTitle>
        <span className="text-caption text-muted-foreground">{t('Sorted by value at API prices')}</span>
      </div>
      <table className="w-full border-collapse text-control">
        <thead>
          <tr className="text-left text-caption text-(--text-3)">
            <th className="pt-1 pb-2.5 pr-3 font-normal">{t('Model')}</th>
            <th className="pt-1 pb-2.5 pr-3 font-normal">{t('Login')}</th>
            <th className="pt-1 pb-2.5 pr-3 text-right font-normal">{t('Turns')}</th>
            <th className="pt-1 pb-2.5 pr-3 text-right font-normal">{t('Tokens')}</th>
            <th className="pt-1 pb-2.5 pr-3 text-right font-normal">{t('Estimated')}</th>
            <th className="pt-1 pb-2.5 pr-3 text-right font-normal">{t('Billed')}</th>
            <th className="w-[110px] pt-1 pb-2.5" />
          </tr>
        </thead>
        <tbody>
          {summary.models.map((entry) => (
            <tr key={`${entry.provider}:${entry.model}`}>
              <td className="py-2 pr-3">
                <span className="flex min-w-0 items-center gap-2">
                  <ProviderIcon provider={entry.provider} size={13} />
                  <span className="truncate">{name(entry.provider, entry.model)}</span>
                </span>
              </td>
              <td className="py-2 pr-3 text-muted-foreground">{login(entry)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{entry.turns}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{compact(entry.tokens)}</td>
              <td className="py-2 pr-3 text-right tabular-nums" title={currency.local(entry.estimatedUsd) ?? undefined}>
                {entry.unpriced === entry.turns ? '—' : money(entry.estimatedUsd)}
              </td>
              <td className="py-2 pr-3 text-right tabular-nums text-muted-foreground">
                {entry.billedUsd > 0 ? money(entry.billedUsd) : '—'}
              </td>
              <td className="py-2">
                <span className="block h-1 w-full overflow-hidden rounded-full bg-fill">
                  <span
                    className="block h-full rounded-full transition-[width] duration-300 ease-out"
                    style={{
                      width: `${share(entry.estimatedUsd, top)}%`,
                      backgroundColor: providerChartColor(entry.provider, dark),
                    }}
                  />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** Agents' turns beside the calls Ramu made for its own work, and what each of those was for. */
function ByWork({ summary, currency }: { summary: CostSummary; currency: Currency }) {
  const rows = [
    { key: 'agents', label: t('Agents'), work: summary.agents, nested: false },
    { key: 'own', label: t('Ramu’s own work'), work: summary.own, nested: false },
    ...summary.own.purposes.map((entry) => ({
      key: entry.purpose,
      label: t(OWN_WORK_LABELS[entry.purpose]),
      work: entry,
      nested: true,
    })),
  ]
  const top = Math.max(summary.agents.estimatedUsd, summary.own.estimatedUsd)
  return (
    <section aria-label={t('Agents and Ramu')}>
      <div className="mb-2 flex items-baseline gap-3">
        <SettingsGroupTitle className="m-0 flex-none text-control whitespace-nowrap text-foreground">
          {t('Agents and Ramu')}
        </SettingsGroupTitle>
        <span className="text-caption text-muted-foreground">
          {t('Ramu’s own model calls: titles, commit messages, asides, reviews, memory upkeep and checks')}
        </span>
      </div>
      <table className="w-full border-collapse text-control">
        <thead>
          <tr className="text-left text-caption text-(--text-3)">
            <th className="pt-1 pb-2.5 pr-3 font-normal">{t('Work')}</th>
            <th className="pt-1 pb-2.5 pr-3 text-right font-normal">{t('Turns')}</th>
            <th className="pt-1 pb-2.5 pr-3 text-right font-normal">{t('Tokens')}</th>
            <th className="pt-1 pb-2.5 pr-3 text-right font-normal">{t('Estimated')}</th>
            <th className="w-[110px] pt-1 pb-2.5" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={cn(row.nested && 'text-muted-foreground')}>
              <td className={cn('py-2 pr-3', row.nested && 'pl-5')}>{row.label}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{row.work.turns}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{compact(row.work.tokens)}</td>
              <td
                className="py-2 pr-3 text-right tabular-nums"
                title={currency.local(row.work.estimatedUsd) ?? undefined}
              >
                {money(row.work.estimatedUsd)}
              </td>
              <td className="py-2">
                {!row.nested && (
                  <span className="block h-1 w-full overflow-hidden rounded-full bg-fill">
                    <span
                      className="block h-full rounded-full bg-brand transition-[width] duration-300 ease-out"
                      style={{ width: `${share(row.work.estimatedUsd, top)}%` }}
                    />
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Notes({ summary, missing }: { summary: CostSummary; missing: string[] }) {
  const notes = [
    t('Estimates use each model’s public API prices for input, output and cache, read once a day.'),
    summary.unpriced > 0 &&
      t('{0} turns ran on a model with no published price and are counted in tokens only.', {
        0: summary.unpriced,
      }),
    summary.untokened > 0 && t('{0} turns reported no tokens.', { 0: summary.untokened }),
    missing.length > 0 && t('Not counted: {0}', { 0: missing.join(', ') }),
  ].filter(Boolean)
  return <p className="m-0 text-caption leading-relaxed text-muted-foreground">{notes.join(' ')}</p>
}
