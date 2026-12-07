import type { AgentProvider, UsageReading } from '@ramu/shared/types'
import { maskEmail, planName, providerName } from '@ramu/shared/providers/providers'
import { ALL_COSTS, type CostFilter } from '@ramu/shared/usageCost'
import { usagePercent, usageTone } from '@ramu/shared/usage/presentation'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { ChartColumn, Gauge } from '@/icons'
import { t, useLanguage } from '../i18n'
import { ListRow, SectionList } from '../navigation/SectionLayout'
import { ProviderIcon } from '../models/ProviderIcon'
import { peakUsage, resetText, usageStatusText, useVisibleUsage, windowLabel } from '../settings/Usage'
import { CostPage, money, useCostView } from './CostPage'

/** The providers in the order every usage view uses, the subscription providers first. */
const ORDER: AgentProvider[] = ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity']

/** Each provider's fullest window, in provider order. */
function providerPeaks(all: UsageReading[]) {
  return ORDER.flatMap((provider) => {
    const peak = peakUsage(all, provider)
    return peak ? [{ provider, peak }] : []
  })
}

/** How full a window is for the ring: a limited one with no percent counts as full. */
const fullness = (reading: UsageReading) => usagePercent(reading) ?? (reading.status === 'limited' ? 100 : 0)

const sameFilter = (a: CostFilter, b: CostFilter) => a.provider === b.provider && a.accountId === b.accountId

/**
 * Usage: the providers and their logins in the list, and in the center their plan limits now and what the work cost
 * over a period. Choosing a provider or login narrows the center to it.
 */
export function UsageSection() {
  useLanguage()
  const usage = useCostView()
  const { limits, accounts, filter, change, view } = usage
  const peaks = providerPeaks(useVisibleUsage())
  const providers = [
    ...new Set([
      ...limits.sections.map((section) => section.provider),
      ...ORDER.filter((provider) => accounts.some((account) => account.provider === provider)),
    ]),
  ]
  const period = view.days === 1 ? t('Today') : t('{0} days', { 0: view.days })
  const costLine = (choice: CostFilter) => {
    const summary = usage.costOf(choice)
    return summary ? `${money(summary.estimatedUsd)} · ${period}` : undefined
  }
  const choose = (next: CostFilter) => change({ filter: next })
  return (
    <>
      <SectionList label={t('Usage')}>
        <ListRow
          icon={<ChartColumn />}
          title={t('All accounts')}
          status={costLine(ALL_COSTS)}
          selected={sameFilter(filter, ALL_COSTS)}
          onClick={() => choose(ALL_COSTS)}
        />
        {providers.map((provider) => {
          const peak = peaks.find((entry) => entry.provider === provider)?.peak
          const own = accounts.filter((account) => account.provider === provider)
          const whole: CostFilter = { provider, accountId: null }
          return (
            <div key={provider} className="flex flex-col gap-0.5">
              <ListRow
                icon={<ProviderIcon provider={provider} size={14} />}
                title={providerName(provider)}
                status={peak ? `${windowLabel(peak)} · ${usageStatusText(peak)}` : costLine(whole)}
                trailing={peak && <UsageRing percent={fullness(peak)} tone={usageTone(peak)} size={14} />}
                selected={sameFilter(filter, whole)}
                onClick={() => choose(whole)}
              />
              {own.length > 1 &&
                own.map((account) => {
                  const choice: CostFilter = { provider, accountId: account.accountId }
                  return (
                    <ListRow
                      key={account.accountId}
                      depth={1}
                      title={
                        [
                          account.name
                            ? limits.reveal
                              ? account.name
                              : maskEmail(account.name)
                            : account.billed
                              ? t('API key')
                              : null,
                          account.plan ? planName(account.plan) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || account.accountId
                      }
                      status={costLine(choice)}
                      selected={sameFilter(filter, choice)}
                      onClick={() => choose(choice)}
                    />
                  )
                })}
            </div>
          )
        })}
      </SectionList>
      <CostPage usage={usage} />
    </>
  )
}

const RING_TONE = { ok: 'text-brand', warn: 'text-need', bad: 'text-bad' } as const

/** A small ring filled to `percent`, coloured by how close it is to the limit. */
function UsageRing({ percent, tone, size }: { percent: number; tone: keyof typeof RING_TONE; size: number }) {
  const radius = 7
  const length = 2 * Math.PI * radius
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" className="flex-none -rotate-90">
      <circle cx="9" cy="9" r={radius} fill="none" strokeWidth="2.5" className="stroke-foreground/15" />
      <circle
        cx="9"
        cy="9"
        r={radius}
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        stroke="currentColor"
        className={RING_TONE[tone]}
        strokeDasharray={`${(Math.max(0, Math.min(100, percent)) / 100) * length} ${length}`}
      />
    </svg>
  )
}

const RAIL_DOT = { warn: '[background:var(--need)]', bad: '[background:var(--bad)]' } as const

/** The rail's spoken name: the fullest plan and how full it is, so a screen reader hears what the dot shows. */
function railLabel(provider: AgentProvider | undefined, reading: UsageReading | null): string {
  if (!provider || !reading) return t('Usage')
  if (reading.status === 'limited') return t('Usage, {0} plan limit reached', { 0: providerName(provider) })
  const percent = usagePercent(reading)
  return percent === null ? t('Usage') : t('Usage, {0}% of {1} plan', { 0: percent, 1: providerName(provider) })
}

/**
 * Usage on the rail, at its foot above the account controls: a plain gauge like its neighbours, with a small dot only
 * when the fullest plan limit is close (amber) or reached (red). The numbers are in its tooltip and the Usage section.
 */
export function UsageRailButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  useLanguage()
  const peaks = providerPeaks(useVisibleUsage())
  const top = peaks.reduce<(typeof peaks)[number] | null>(
    (most, entry) => (!most || fullness(entry.peak) > fullness(most.peak) ? entry : most),
    null,
  )
  const tone = top ? usageTone(top.peak) : 'ok'
  const numbers = peaks
    .map(({ provider, peak }) =>
      [providerName(provider), windowLabel(peak), usageStatusText(peak), resetText(peak.resetsAt)]
        .filter(Boolean)
        .join(' · '),
    )
    .join('\n')
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn(
        'relative overflow-visible size-9 flex-none justify-center border-transparent bg-transparent p-0 hover:bg-hover hover:text-foreground',
        active ? 'text-foreground' : 'text-muted-foreground',
      )}
      aria-pressed={active}
      aria-label={railLabel(top?.provider, top?.peak ?? null)}
      aria-description={numbers || undefined}
      title={numbers ? `${t('Usage')}\n${numbers}` : t('Usage')}
      onClick={onClick}
    >
      {active && (
        <span
          className="absolute top-1/2 -left-1 h-5 w-[3px] -translate-y-1/2 rounded-full bg-(--primary)"
          aria-hidden="true"
        />
      )}
      <Gauge size={18} />
      {tone !== 'ok' && (
        <span
          data-tone={tone}
          className={cn(
            'absolute right-[3px] bottom-[3px] size-1.5 rounded-full pointer-events-none [box-shadow:0_0_0_1.5px_var(--window)]',
            RAIL_DOT[tone],
          )}
          aria-hidden="true"
        />
      )}
    </Button>
  )
}
