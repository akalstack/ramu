import { ListSkeleton } from './Skeleton'
import { useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import type { AgentProvider } from '@ramu/shared/types'
import { planName, providerName, unnamedLogin } from '@ramu/shared/providers/providers'
import {
  assumesStandardSeat,
  ALL_COSTS,
  convertUsd,
  costAccounts,
  costSummary,
  dayRange,
  filterCostReports,
  localCurrency,
  modelTitle,
  OWN_WORK_LABELS,
  type CostFilter,
  type CostReport,
  type CostSummary,
  type ExchangeRates,
} from '@ramu/shared/usageCost'
import { ChevronRight } from '../icons'
import { useAccountNamesShown } from '../runtime/accountNames'
import { AccountNamesToggle } from './AccountNamesToggle'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { font, space, useTheme } from '../theme'
import { ProviderIcon } from './Logos'
import { Card, Divider, Row, SectionLabel, Segmented, Sheet, T, iconRowDivider } from './ui'
import { RowLabel } from './SettingRows'
import { Hint } from './SettingRows'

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
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps -- keyed on the range, the hosts and whether each is online
  // Keeps the last reading while another period or host loads, so the page changes in place instead of blanking.
  return state
}

/** Where this phone keeps the currency shown beside US dollars. */
const CURRENCY_KEY = 'cost-currency'

/**
 * The second currency, chosen on this phone or taken from its locale, and the day's rates from an online host. US
 * dollars show no second figure, and neither does a currency without a rate.
 */
function useCurrency(locale: string) {
  const store = useStore()
  const currency = store.drafts[CURRENCY_KEY] || localCurrency(Intl.DateTimeFormat().resolvedOptions().locale)
  const host = store.computers.find((computer) => store.isOnline(computer.id))?.id ?? null
  const [rates, setRates] = useState<ExchangeRates | null>(null)
  useEffect(() => {
    if (!host) return
    let live = true
    void (store.invoke(host, 'usage.rates') as Promise<ExchangeRates | null>)
      .catch(() => null)
      .then((read) => live && setRates(read))
    return () => {
      live = false
    }
  }, [host]) // eslint-disable-line react-hooks/exhaustive-deps -- read again only for another host
  const local = (usd: number) => {
    if (currency === 'USD') return null
    const value = convertUsd(usd, currency, rates)
    return value === null
      ? null
      : new Intl.NumberFormat(locale, {
          style: 'currency',
          currency,
          maximumFractionDigits: 0,
          ...(Math.abs(value) >= 100_000 ? { notation: 'compact' as const } : {}),
        }).format(value)
  }
  return { currency, rates, local, choose: (code: string) => store.setDraft(CURRENCY_KEY, code) }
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
  const accountLabel = (account: (typeof accounts)[number]) =>
    [
      account.name && reveal
        ? account.name
        : unnamedLogin(
            account.accountId === 'default'
              ? { fallback: 'default' }
              : {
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
        <Card style={{ marginHorizontal: space.l, marginTop: space.m }}>
          {accounts.length > 1 ? (
            <Row onPress={() => setChoosing('account')}>
              <RowLabel title={say('Account')} help={filterLabel} />
              <ChevronRight size={16} color={c.text2} />
            </Row>
          ) : null}
          {accounts.length > 1 && hostChoices.length > 1 ? <Divider inset={space.m} /> : null}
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
      <Sheet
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
      </Sheet>
      {!summary ? (
        // A first reading only: another period or host keeps the last one on screen while it loads.
        <ListSkeleton rows={4} rowHeight={56} label={say('Reading usage…')} />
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
          <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.s }}>
            <Days summary={summary} />
            <View style={{ flexDirection: 'row', gap: space.m }}>
              <Legend color={c.text} label={say('Billed')} />
              <Legend color={c.accent} label={say('Estimated')} />
            </View>
          </Card>
          {summary.plans.length || summary.unpricedPlans.length ? (
            <>
              <SectionLabel>{say('Plans')}</SectionLabel>
              <Card style={{ marginHorizontal: space.l }}>
                {summary.plans.map((plan, index) => {
                  const paid = plan.savedUsd >= 0
                  const end = Math.max(plan.valueUsd, plan.planUsd)
                  return (
                    <View key={`${plan.provider}:${plan.accountId}`}>
                      {index ? <Divider inset={space.m} /> : null}
                      <View style={{ padding: space.m, gap: space.s }}>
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
                        <View style={{ height: 4, borderRadius: 2, backgroundColor: c.fill }}>
                          <View
                            style={{
                              position: 'absolute',
                              left: 0,
                              top: 0,
                              bottom: 0,
                              borderRadius: 2,
                              width: `${end > 0 ? (plan.valueUsd / end) * 100 : 0}%`,
                              backgroundColor: paid ? c.ok : c.need,
                            }}
                          />
                          <View
                            style={{
                              position: 'absolute',
                              top: -2,
                              bottom: -2,
                              width: 2,
                              left: `${end > 0 ? (plan.planUsd / end) * 100 : 0}%`,
                              backgroundColor: c.text,
                            }}
                          />
                        </View>
                        <T size={font.caption} style={{ color: paid ? c.ok : c.need }}>
                          {paid
                            ? say('Saved {0}', { 0: money(plan.savedUsd) })
                            : say('{0} short of paying for itself', { 0: money(-plan.savedUsd) })}
                        </T>
                      </View>
                    </View>
                  )
                })}
                {/* In the value at API prices but in no saving, since the plan's price is not known. */}
                {summary.unpricedPlans.map((plan, index) => (
                  <View key={`${plan.provider}:${plan.accountId}`}>
                    {index || summary.plans.length ? <Divider {...iconRowDivider(16, space.m, space.s)} /> : null}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, padding: space.m }}>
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
                  </View>
                ))}
              </Card>
            </>
          ) : null}
          <SectionLabel>{say('Tokens')}</SectionLabel>
          <Tokens summary={summary} compact={compact} />
          <SectionLabel>{say('By model')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {summary.models.slice(0, 8).map((entry, index) => (
              <View key={`${entry.provider}:${entry.model}`}>
                {index ? <Divider {...iconRowDivider(15, space.m, space.s)} /> : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, padding: space.m }}>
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
              </View>
            ))}
          </Card>
          {summary.own.turns > 0 ? (
            <>
              <SectionLabel>{say('Agents and Ramu')}</SectionLabel>
              <Card style={{ marginHorizontal: space.l }}>
                {[
                  { key: 'agents', label: say('Agents'), work: summary.agents, nested: false },
                  { key: 'own', label: say('Ramu’s own work'), work: summary.own, nested: false },
                  ...summary.own.purposes.map((entry) => ({
                    key: entry.purpose,
                    label: say(OWN_WORK_LABELS[entry.purpose]),
                    work: entry,
                    nested: true,
                  })),
                ].map((row, index) => (
                  <View key={row.key}>
                    {index ? <Divider inset={space.m} /> : null}
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: space.s,
                        padding: space.m,
                        paddingLeft: row.nested ? space.m * 2 : space.m,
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
              <Sheet open={picking} onClose={() => setPicking(false)} title={say('Also show cost in')}>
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
              </Sheet>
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
      <View style={{ marginTop: space.s }}>
        {lines.map(([label, value]) => (
          <View
            key={label}
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              paddingVertical: space.s,
              borderTopWidth: 1,
              borderTopColor: c.line,
            }}
          >
            <T tone="text2">{label}</T>
            <T style={{ fontVariant: ['tabular-nums'] }}>{[money(value), local(value)].filter(Boolean).join(' · ')}</T>
          </View>
        ))}
      </View>
    </View>
  )
}

function Days({ summary }: { summary: CostSummary }) {
  const { c } = useTheme()
  // Up to the last 30 days, so each bar stays wide enough to see.
  const days = summary.days.slice(-30)
  const top = Math.max(0.01, ...days.map((day) => day.billedUsd + day.estimatedUsd))
  return (
    <View
      style={{
        height: 110,
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 2,
        borderBottomWidth: 1,
        borderBottomColor: c.line,
      }}
    >
      {days.map((day) => (
        <View key={day.day} style={{ flex: 1, justifyContent: 'flex-end', height: '100%' }}>
          <View
            style={{
              height: `${(day.estimatedUsd / top) * 100}%`,
              backgroundColor: c.accent,
              opacity: 0.6,
              borderTopLeftRadius: 2,
              borderTopRightRadius: 2,
            }}
          />
          <View style={{ height: `${(day.billedUsd / top) * 100}%`, backgroundColor: c.text }} />
        </View>
      ))}
    </View>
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
