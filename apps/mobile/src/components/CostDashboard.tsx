import { LoadingLine } from './LoadingLine'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import type { AgentProvider } from '@ramu/shared/types'
import { planName, providerName, unnamedLogin } from '@ramu/shared/providers/providers'
import { defaultLoginName } from '@ramu/shared/providers/accountLabel'
import {
  assumesStandardSeat,
  ALL_COSTS,
  costAccounts,
  costSummary,
  dayRange,
  defaultSelectedDay,
  filterCostReports,
  modelTitle,
  OWN_WORK_LABELS,
  providerChartColor,
  type CostFilter,
  type CostReport,
  type CostSummary,
} from '@ramu/shared/usageCost'
import { ChevronRight } from '../icons'
import { useAccountNamesShown } from '../runtime/accountNames'
import { AccountNamesToggle } from './AccountNamesToggle'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useStore } from '../runtime/store'
import { useCurrency } from '../runtime/useCurrency'
import { useSay } from '../i18n'
import { font, space, useTheme } from '../theme'
import { ProviderIcon } from './Logos'
import { Card, MarkedBar, Row, SectionLabel, Segmented, T } from './ui'
import { RowLabel } from './SettingRows'
import { Hint } from './SettingRows'
import { useHostChanges } from '../runtime/useHostChanges'
import { PickSheet } from './PickSheet'

const RANGES = ['1', '7', '30', '90'] as const
type Range = (typeof RANGES)[number]

/** Every online host's report for the same days; a host that could not be read is named, never counted as zero. */
function useCostReports(days: number) {
  const store = useStore()
  const hosts = store.computers.filter((computer) => computer.status !== 'revoked')
  const key = `${days}|${hosts.map((computer) => `${computer.id}:${store.isOnline(computer.id)}`).join(',')}`
  const [state, setState] = useState<{
    key: string
    reports: { hostId: string; name: string; report: CostReport }[]
    missing: string[]
  } | null>(null)
  const [spent, setSpent] = useState(0)
  // A turn that ends has added to what was spent.
  useHostChanges(
    hosts.map((computer) => computer.id),
    [],
    () => setSpent((value) => value + 1),
    (channel, payload) => channel === 'agent:event' && payload.event.kind === 'result',
  )
  useEffect(() => {
    let live = true
    void Promise.all(
      hosts.map(async (computer) => ({
        hostId: computer.id,
        name: computer.name,
        report: store.isOnline(computer.id)
          ? await (store.invoke(computer.id, 'usage.costs', days) as Promise<CostReport>).catch(() => null)
          : null,
      })),
    ).then((read) => {
      if (!live) return
      setState({
        key,
        reports: read.flatMap((entry) =>
          entry.report ? [{ hostId: entry.hostId, name: entry.name, report: entry.report }] : [],
        ),
        missing: read.filter((entry) => !entry.report).map((entry) => entry.name),
      })
    })
    return () => {
      live = false
    }
  }, [key, spent]) // eslint-disable-line react-hooks/exhaustive-deps -- keyed on the range, the hosts and whether each is online
  // Keeps the last reading while another period or host loads, so the page changes in place instead of blanking.
  return state
}

/**
 * What agents' work cost on every paired host, as on the desktop: what subscriptions saved first, then the days, the
 * plans and the tokens.
 */
export function CostDashboard() {
  const say = useSay()
  const store = useStore()
  const { c } = useTheme()
  const [range, setRange] = useState<Range>('30')
  const read = useCostReports(Number(range))
  const [host, setHost] = useState<string | null>(null)
  const [chosen, setChosen] = useState<CostFilter>(ALL_COSTS)
  const [choosing, setChoosing] = useState<'account' | 'host' | null>(null)
  const reveal = useAccountNamesShown('usage')
  const hostReports = useMemo(
    () => (read?.reports ?? []).filter((entry) => !host || entry.hostId === host).map((entry) => entry.report),
    [read, host],
  )
  const accounts = useMemo(() => costAccounts(hostReports), [hostReports])
  // A login no longer in the period counts everything rather than showing an empty page.
  const filter =
    chosen.provider &&
    accounts.some(
      (account) =>
        account.provider === chosen.provider && (chosen.accountId === null || account.accountId === chosen.accountId),
    )
      ? chosen
      : ALL_COSTS
  const summary = useMemo(
    () => (read ? costSummary(filterCostReports(hostReports, filter)) : null),
    [read, hostReports, filter],
  )
  // Hidden, a login keeps only its place among its provider's, as the plan limits name it; never its raw id.
  const hostConfig = host ? store.appPreferences[host]?.providerBinaries : undefined
  const accountLabel = (account: (typeof accounts)[number]) => {
    const inConfig =
      account.accountId === 'default' ||
      !!hostConfig?.[account.provider]?.accounts?.some((entry) => entry.id === account.accountId)
    return [
      account.name && reveal
        ? account.name
        : inConfig
          ? defaultLoginName(hostConfig, account.provider, account.accountId, say, account.billed)
          : unnamedLogin(
              {
                fallback: 'numbered',
                number: accounts.filter((other) => other.provider === account.provider).indexOf(account) + 1,
              },
              say,
              account.billed,
            ),
      account.plan ? planName(account.plan) : null,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  // A plan's login is named only beside another of its provider's, and only while names are shown here.
  const namedPlan = (plan: { provider: AgentProvider; name?: string }) =>
    reveal &&
    summary &&
    [...summary.plans, ...summary.unpricedPlans].filter((other) => other.provider === plan.provider).length > 1
      ? plan.name
      : null
  const providers = [...new Set(accounts.map((account) => account.provider))]
  const filterLabel = !filter.provider
    ? say('All accounts')
    : filter.accountId === null
      ? providerName(filter.provider)
      : `${providerName(filter.provider)} · ${accountLabel(
          accounts.find((account) => account.provider === filter.provider && account.accountId === filter.accountId)!,
        )}`
  const hostChoices = read?.reports ?? []
  const locale = store.language === 'id' ? 'id-ID' : 'en-US'
  const currency = useCurrency(locale)
  const [picking, setPicking] = useState(false)
  const codes = Object.keys(currency.rates?.rates ?? {})
    .filter((code) => code !== 'USD')
    .sort()
  const money = (value: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: Math.abs(value) >= 1000 ? 0 : 2,
    }).format(value)
  const compact = (value: number) =>
    new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
  return (
    <>
      <View style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
        <Segmented<Range>
          value={range}
          onChange={setRange}
          options={RANGES.map((key) => ({ key, label: key === '1' ? say('Today') : say('{0} days', { 0: key }) }))}
        />
        <View style={{ flexDirection: 'row', marginTop: space.s }}>
          <AccountNamesToggle place="usage" />
        </View>
      </View>
      {accounts.length > 1 || hostChoices.length > 1 ? (
        <Card style={{ marginHorizontal: space.l, marginTop: space.m, paddingVertical: space.xs }}>
          {accounts.length > 1 ? (
            <Row onPress={() => setChoosing('account')}>
              <RowLabel title={say('Account')} help={filterLabel} />
              <ChevronRight size={16} color={c.text2} />
            </Row>
          ) : null}
          {hostChoices.length > 1 ? (
            <Row onPress={() => setChoosing('host')}>
              <RowLabel
                title={say('Host')}
                help={hostChoices.find((entry) => entry.hostId === host)?.name ?? say('All hosts')}
              />
              <ChevronRight size={16} color={c.text2} />
            </Row>
          ) : null}
        </Card>
      ) : null}
      <PickSheet
        open={choosing !== null}
        onClose={() => setChoosing(null)}
        title={choosing === 'host' ? say('Host') : say('Account')}
      >
        {choosing === 'host' ? (
          <SheetGroup>
            {[{ hostId: null, name: say('All hosts') }, ...hostChoices].map((entry) => (
              <SheetOption
                key={entry.hostId ?? 'all'}
                title={entry.name}
                selected={host === entry.hostId}
                onPress={() => {
                  setHost(entry.hostId)
                  setChoosing(null)
                }}
              />
            ))}
          </SheetGroup>
        ) : (
          <>
            <SheetGroup>
              <SheetOption
                title={say('All accounts')}
                selected={!filter.provider}
                onPress={() => {
                  setChosen(ALL_COSTS)
                  setChoosing(null)
                }}
              />
            </SheetGroup>
            {providers.map((provider) => {
              const own = accounts.filter((account) => account.provider === provider)
              return (
                <SheetGroup key={provider} title={providerName(provider)}>
                  <SheetOption
                    title={
                      own.length > 1 ? say('All {0} accounts', { 0: providerName(provider) }) : providerName(provider)
                    }
                    selected={filter.provider === provider && filter.accountId === null}
                    onPress={() => {
                      setChosen({ provider, accountId: null })
                      setChoosing(null)
                    }}
                  />
                  {own.length > 1
                    ? own.map((account) => (
                        <SheetOption
                          key={account.accountId}
                          title={accountLabel(account)}
                          selected={filter.provider === provider && filter.accountId === account.accountId}
                          onPress={() => {
                            setChosen({ provider, accountId: account.accountId })
                            setChoosing(null)
                          }}
                        />
                      ))
                    : null}
                </SheetGroup>
              )
            })}
          </>
        )}
      </PickSheet>
      {!summary ? (
        // A first reading only: another period or host keeps the last one on screen while it loads.
        <LoadingLine label={say('Reading usage…')} />
      ) : !summary.turns ? (
        <Hint>
          {filter.provider || host
            ? say('No finished turns for this choice in this period.')
            : say('No finished turns in this period yet. Cost appears once agents run.')}
        </Hint>
      ) : (
        <>
          <Headline summary={summary} money={money} local={currency.local} />
          <SectionLabel>{say('Daily cost')}</SectionLabel>
          <DailyCostCard summary={summary} locale={locale} money={money} local={currency.local} />
          {summary.plans.length || summary.unpricedPlans.length ? (
            <>
              <SectionLabel>{say('Plans')}</SectionLabel>
              <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.l }}>
                {summary.plans.map((plan) => {
                  const paid = plan.savedUsd >= 0
                  const end = Math.max(plan.valueUsd, plan.planUsd)
                  return (
                    <View key={`${plan.provider}:${plan.accountId}`} style={{ gap: space.s }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                        <ProviderIcon provider={plan.provider} size={16} />
                        <View style={{ flex: 1 }}>
                          <T
                            size={font.cardTitle}
                            weight="500"
                          >{`${providerName(plan.provider)} ${planName(plan.plan)}`}</T>
                          <T size={font.caption} tone="text2" numberOfLines={2}>
                            {[
                              namedPlan(plan),
                              dayRange(plan.from, plan.to, locale),
                              say('{0} at API prices', {
                                0: [money(plan.valueUsd), currency.local(plan.valueUsd)].filter(Boolean).join(' · '),
                              }),
                              say('{0}/mo', { 0: money(plan.monthlyUsd) }),
                              assumesStandardSeat(plan.provider, plan.plan) ? say('Standard seat assumed') : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </T>
                        </View>
                        <T weight="600" style={{ color: paid ? c.ok : c.need }}>
                          {`${(plan.planUsd > 0 ? plan.valueUsd / plan.planUsd : 0).toFixed(1)}×`}
                        </T>
                      </View>
                      <MarkedBar
                        value={end > 0 ? (plan.valueUsd / end) * 100 : 0}
                        mark={end > 0 ? (plan.planUsd / end) * 100 : 0}
                        color={paid ? c.ok : c.need}
                      />
                      <T size={font.caption} style={{ color: paid ? c.ok : c.need }}>
                        {paid
                          ? say('Saved {0}', { 0: money(plan.savedUsd) })
                          : say('{0} short of paying for itself', { 0: money(-plan.savedUsd) })}
                      </T>
                    </View>
                  )
                })}
                {/* In the value at API prices but in no saving, since the plan's price is not known. */}
                {summary.unpricedPlans.map((plan) => (
                  <View
                    key={`${plan.provider}:${plan.accountId}`}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}
                  >
                    <ProviderIcon provider={plan.provider} size={16} />
                    <View style={{ flex: 1 }}>
                      <T
                        size={font.cardTitle}
                        weight="500"
                      >{`${providerName(plan.provider)} ${plan.plan ? planName(plan.plan) : say('Subscription')}`}</T>
                      <T size={font.caption} tone="text2" numberOfLines={2}>
                        {[namedPlan(plan), say('No known plan price')].filter(Boolean).join(' · ')}
                      </T>
                    </View>
                    <T style={{ fontVariant: ['tabular-nums'] }}>{money(plan.valueUsd)}</T>
                  </View>
                ))}
              </Card>
            </>
          ) : null}
          <SectionLabel>{say('Tokens')}</SectionLabel>
          <Tokens summary={summary} compact={compact} />
          <SectionLabel>{say('By model')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.m }}>
            {summary.models.slice(0, 8).map((entry) => (
              <View
                key={`${entry.provider}:${entry.model}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}
              >
                <ProviderIcon provider={entry.provider} size={15} />
                <View style={{ flex: 1 }}>
                  <T numberOfLines={1}>{modelName(entry.provider, entry.model, say)}</T>
                  <T size={font.caption} tone="text2">
                    {say('{0} turns · {1} tokens', { 0: entry.turns, 1: compact(entry.tokens) })}
                  </T>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <T style={{ fontVariant: ['tabular-nums'] }}>
                    {entry.unpriced === entry.turns ? '—' : money(entry.estimatedUsd)}
                  </T>
                  {entry.billedUsd > 0 ? (
                    <T size={font.caption} tone="text2">
                      {say('{0} billed', { 0: money(entry.billedUsd) })}
                    </T>
                  ) : null}
                </View>
              </View>
            ))}
          </Card>
          {summary.own.turns > 0 ? (
            <>
              <SectionLabel>{say('Agents and Ramu')}</SectionLabel>
              <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.m }}>
                {[
                  { key: 'agents', label: say('Agents'), work: summary.agents, nested: false },
                  { key: 'own', label: say('Ramu’s own work'), work: summary.own, nested: false },
                  ...summary.own.purposes.map((entry) => ({
                    key: entry.purpose,
                    label: say(OWN_WORK_LABELS[entry.purpose]),
                    work: entry,
                    nested: true,
                  })),
                ].map((row) => (
                  <View
                    key={row.key}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: space.s,
                      paddingLeft: row.nested ? space.m : 0,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <T numberOfLines={1} tone={row.nested ? 'text2' : 'text'}>
                        {row.label}
                      </T>
                      <T size={font.caption} tone="text2">
                        {say('{0} turns · {1} tokens', { 0: row.work.turns, 1: compact(row.work.tokens) })}
                      </T>
                    </View>
                    <T style={{ fontVariant: ['tabular-nums'] }}>{money(row.work.estimatedUsd)}</T>
                  </View>
                ))}
              </Card>
            </>
          ) : null}
          {codes.length ? (
            <>
              <SectionLabel>{say('Currency')}</SectionLabel>
              <Card style={{ marginHorizontal: space.l }}>
                <Row onPress={() => setPicking(true)}>
                  <RowLabel
                    title={say('Also show cost in')}
                    help={currency.currency === 'USD' ? say('Nothing else') : currency.currency}
                  />
                  <ChevronRight size={16} color={c.text2} />
                </Row>
              </Card>
              <PickSheet open={picking} onClose={() => setPicking(false)} title={say('Also show cost in')}>
                <SheetGroup>
                  {['USD', ...codes].map((code) => (
                    <SheetOption
                      key={code}
                      title={code === 'USD' ? say('Nothing else') : code}
                      selected={currency.currency === code}
                      onPress={() => {
                        currency.choose(code)
                        setPicking(false)
                      }}
                    />
                  ))}
                </SheetGroup>
              </PickSheet>
            </>
          ) : null}
          <Hint>
            {[
              say('Estimates use each model’s public API prices for input, output and cache, read once a day.'),
              summary.unpriced
                ? say('{0} turns ran on a model with no published price and are counted in tokens only.', {
                    0: summary.unpriced,
                  })
                : '',
              read?.missing.length ? say('Not counted: {0}', { 0: read.missing.join(', ') }) : '',
            ]
              .filter(Boolean)
              .join(' ')}
          </Hint>
        </>
      )}
    </>
  )
}

const modelName = (provider: AgentProvider, model: string, say: ReturnType<typeof useSay>) =>
  model ? modelTitle(model) : `${providerName(provider)} · ${say('Default model')}`

function Headline({
  summary,
  money,
  local,
}: {
  summary: CostSummary
  money: (value: number) => string
  local: (usd: number) => string | null
}) {
  const say = useSay()
  const { c } = useTheme()
  const lines = [
    [say('Value at API prices'), summary.estimatedUsd],
    ...(summary.plans.length ? [[say('Plans'), summary.plansUsd] as const] : []),
    [say('Billed to API keys'), summary.billedUsd],
  ] as const
  return (
    <View style={{ paddingHorizontal: space.l, paddingTop: space.l }}>
      {summary.plans.length ? (
        <>
          <T size={font.caption} tone="text2">
            {say('Saved with plans')}
          </T>
          <T
            size={font.largeTitle}
            weight="600"
            style={{ color: summary.savedUsd >= 0 ? c.ok : c.need, fontVariant: ['tabular-nums'], marginVertical: 2 }}
          >
            {money(summary.savedUsd)}
          </T>
          {local(summary.savedUsd) ? (
            <T tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
              {local(summary.savedUsd)}
            </T>
          ) : null}
        </>
      ) : null}
      <Card style={{ marginTop: space.m, padding: space.m, gap: space.s }}>
        {lines.map(([label, value]) => (
          <View
            key={label}
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: space.m,
            }}
          >
            <T size={font.control} tone="text2">
              {label}
            </T>
            <T size={font.control} style={{ fontVariant: ['tabular-nums'] }}>
              {[money(value), local(value)].filter(Boolean).join(' · ')}
            </T>
          </View>
        ))}
      </Card>
    </View>
  )
}

type DailyChartMode = 'provider' | 'billing'

function DailyCostCard({
  summary,
  locale,
  money,
  local,
}: {
  summary: CostSummary
  locale: string
  money: (value: number) => string
  local: (usd: number) => string | null
}) {
  const say = useSay()
  const { c, scheme } = useTheme()
  const dark = scheme === 'dark'
  // Up to the last 30 days, so each bar stays wide enough to tap and read.
  const days = summary.days.slice(-30)
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [chartMode, setChartMode] = useState<DailyChartMode>('provider')
  const hasBilled = summary.billedUsd > 0
  const mode: DailyChartMode = hasBilled ? chartMode : 'provider'
  const fallbackIndex = defaultSelectedDay(days)
  const selectedIndex = selectedDay !== null ? days.findIndex((day) => day.day === selectedDay) : -1
  const activeIndex = selectedIndex >= 0 ? selectedIndex : fallbackIndex
  const shown = days[activeIndex]
  const shownTotal = shown ? shown.estimatedUsd + shown.billedUsd : 0
  const shownLocal = shown ? local(shownTotal) : null
  const planEstimatedTotal = summary.days.reduce((sum, day) => sum + day.estimatedUsd, 0)
  const top = Math.max(0.01, ...days.map((day) => day.billedUsd + day.estimatedUsd))
  const formatDate = (day: string, style: 'short' | 'long') =>
    new Date(`${day}T12:00:00`).toLocaleDateString(locale, {
      ...(style === 'long' ? { weekday: 'short' } : {}),
      month: 'short',
      day: 'numeric',
    })
  return (
    <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.m }}>
      {hasBilled && days.length > 1 ? (
        <Segmented<DailyChartMode>
          value={mode}
          onChange={setChartMode}
          options={[
            { key: 'provider', label: say('By provider') },
            { key: 'billing', label: say('Billed & estimated') },
          ]}
        />
      ) : null}
      {shown ? (
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.s }}>
            <T size={font.cardTitle} weight="600">
              {formatDate(shown.day, 'long')}
            </T>
            <T size={font.cardTitle} weight="600" style={{ fontVariant: ['tabular-nums'] }}>
              {[money(shownTotal), shownLocal].filter(Boolean).join(' · ')}
            </T>
          </View>
          <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
            {shown.turns > 0
              ? say('{0} estimated, {1} billed, {2} turns', {
                  0: money(shown.estimatedUsd),
                  1: money(shown.billedUsd),
                  2: shown.turns,
                })
              : say('No activity')}
          </T>
          {shown.providers.length > 0 ? (
            <View
              style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, rowGap: space.xs, marginTop: 2 }}
            >
              {shown.providers.map((entry) => {
                const billedTag =
                  entry.billedUsd > 0
                    ? entry.estimatedUsd > 0
                      ? ` (${say('{0} billed', { 0: money(entry.billedUsd) })})`
                      : ` · ${say('Billed')}`
                    : ''
                return (
                  <View key={entry.provider} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <View
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 2,
                        backgroundColor: providerChartColor(entry.provider, dark),
                      }}
                    />
                    <T size={font.caption} tone="text2">
                      {providerName(entry.provider)}
                    </T>
                    <T size={font.caption} style={{ fontVariant: ['tabular-nums'] }}>
                      {money(entry.totalUsd)}
                    </T>
                    {billedTag ? (
                      <T size={font.caption} tone="text2">
                        {billedTag}
                      </T>
                    ) : null}
                  </View>
                )
              })}
            </View>
          ) : null}
        </View>
      ) : null}
      {days.length > 1 ? (
        <View style={{ gap: space.xs }}>
          <View style={{ height: 116, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
            {days.map((day, index) => {
              const total = day.billedUsd + day.estimatedUsd
              const visibleProviders = day.providers.filter((entry) => entry.totalUsd > 0)
              const isSelected = index === activeIndex
              const dimmed = selectedIndex >= 0 && !isSelected
              const providerSummary = visibleProviders
                .map((entry) => `${providerName(entry.provider)} ${money(entry.totalUsd)}`)
                .join(', ')
              return (
                <Pressable
                  key={day.day}
                  accessibilityRole="button"
                  accessibilityLabel={
                    providerSummary
                      ? `${formatDate(day.day, 'long')}: ${money(total)} (${providerSummary})`
                      : `${formatDate(day.day, 'long')}: ${money(total)}`
                  }
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => setSelectedDay((current) => (current === day.day ? null : day.day))}
                  style={{
                    flex: 1,
                    height: '100%',
                    flexDirection: 'column-reverse',
                    justifyContent: 'flex-start',
                    overflow: 'hidden',
                    opacity: dimmed ? 0.45 : 1,
                    backgroundColor: isSelected && selectedIndex >= 0 ? c.hover : 'transparent',
                    borderTopLeftRadius: 3,
                    borderTopRightRadius: 3,
                  }}
                >
                  {mode === 'provider' ? (
                    visibleProviders.map((entry, segmentIndex) => (
                      <View
                        key={entry.provider}
                        style={{
                          height: `${(entry.totalUsd / top) * 100}%`,
                          minHeight: 2,
                          backgroundColor: providerChartColor(entry.provider, dark),
                          ...(segmentIndex === visibleProviders.length - 1
                            ? { borderTopLeftRadius: 2, borderTopRightRadius: 2 }
                            : null),
                        }}
                      />
                    ))
                  ) : (
                    <>
                      {day.billedUsd > 0 ? (
                        <View
                          style={{
                            height: `${(day.billedUsd / top) * 100}%`,
                            minHeight: 2,
                            backgroundColor: c.text,
                            ...(day.estimatedUsd <= 0 ? { borderTopLeftRadius: 2, borderTopRightRadius: 2 } : null),
                          }}
                        />
                      ) : null}
                      {day.estimatedUsd > 0 ? (
                        <View
                          style={{
                            height: `${(day.estimatedUsd / top) * 100}%`,
                            minHeight: 2,
                            backgroundColor: c.accent,
                            opacity: 0.75,
                            borderTopLeftRadius: 2,
                            borderTopRightRadius: 2,
                          }}
                        />
                      ) : null}
                    </>
                  )}
                </Pressable>
              )
            })}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T size={font.micro} tone="text3">
              {days[0] ? formatDate(days[0].day, 'short') : ''}
            </T>
            <T size={font.micro} tone="text3">
              {days[days.length - 1] ? formatDate(days[days.length - 1]!.day, 'short') : ''}
            </T>
          </View>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, rowGap: space.xs }}>
        {mode === 'provider' ? (
          summary.providers.map((entry) => (
            <Legend
              key={entry.provider}
              color={providerChartColor(entry.provider, dark)}
              label={`${providerName(entry.provider)} ${money(entry.totalUsd)}`}
            />
          ))
        ) : (
          <>
            <Legend color={c.text} label={`${say('Billed')} ${money(summary.billedUsd)}`} />
            <Legend color={c.accent} label={`${say('Estimated')} ${money(planEstimatedTotal)}`} />
          </>
        )}
      </View>
    </Card>
  )
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: color }} />
      <T size={font.caption} tone="text2">
        {label}
      </T>
    </View>
  )
}

function Tokens({ summary, compact }: { summary: CostSummary; compact: (value: number) => string }) {
  const say = useSay()
  const { c } = useTheme()
  const { input, output, cacheRead, cacheWrite, unsplit } = summary.tokens
  const total = input + output + cacheRead + cacheWrite + unsplit
  const parts = [
    { label: say('Cache read'), value: cacheRead, color: c.accentSoft },
    { label: say('New input'), value: input, color: c.accent },
    { label: say('Output'), value: output, color: c.ok },
    { label: say('Cache write'), value: cacheWrite, color: c.need },
    ...(unsplit > 0 ? [{ label: say('Input, cache not recorded'), value: unsplit, color: c.text3 }] : []),
  ]
  return (
    <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.m }}>
      <View style={{ flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2 }}>
        {parts
          .filter((part) => part.value > 0)
          .map((part) => (
            <View key={part.label} style={{ flex: part.value, backgroundColor: part.color }} />
          ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space.s }}>
        {parts.map((part) => (
          <View key={part.label} style={{ width: '50%', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: part.color }} />
            <T size={font.caption} tone="text2">
              {`${part.label} ${compact(part.value)}`}
            </T>
          </View>
        ))}
      </View>
      <T size={font.caption} tone="text2">
        {say('{0} in {1} turns', { 0: compact(total), 1: summary.turns })}
      </T>
    </Card>
  )
}
