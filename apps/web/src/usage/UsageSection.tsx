import type { AgentProvider, UsageReading } from '@ramu/shared/types'
import { maskEmail, planName, providerName } from '@ramu/shared/providers/providers'
import { ALL_COSTS, type CostFilter } from '@ramu/shared/usageCost'
import { headlineWindows, usagePercent, usageTone } from '@ramu/shared/usage/presentation'
import { ChartColumn } from '@/icons'
import { t, useLanguage } from '../i18n'
import { ListRow, SectionList } from '../navigation/SectionLayout'
import { ProviderIcon } from '../models/ProviderIcon'
import { peakUsage, resetText, usageStatusText, useVisibleUsage, windowLabel } from '../settings/Usage'
import { MeterTrack, USAGE_FILL } from '@/components/meter'
import { cn } from 'cn'
import { CostPage, money, useCostView } from './CostPage'

/** The providers in the order every usage view uses, the subscription providers first. */
const ORDER: AgentProvider[] = ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity']

/** Each provider's fullest window, in provider order. */
export function providerPeaks(all: UsageReading[]) {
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
              <WindowMeters
                readings={limits.sections.find((section) => section.provider === provider)?.rows[0]?.readings ?? []}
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

const WINDOW_TEXT = { ok: 'text-foreground', warn: 'text-need', bad: 'text-bad' } as const

/**
 * The login in use's plan windows under its provider in the list: each a 4px meter with how much is used and when it
 * resets, so the limits read from either view.
 */
function WindowMeters({ readings }: { readings: readonly UsageReading[] }) {
  const shown = headlineWindows(readings)
  if (!shown.length) return null
  return (
    <div className="grid grid-cols-2 gap-x-3.5 pt-0.5 pr-2 pb-2 pl-8">
      {shown.map((reading) => {
        const percent = usagePercent(reading)
        const tone = usageTone(reading)
        const reset = resetText(reading.resetsAt)
        return (
          <div key={reading.window} className="flex min-w-0 flex-col gap-1">
            <div className="flex items-baseline gap-1.5 text-caption text-(--text-3)">
              <span className="min-w-0 truncate">{windowLabel(reading)}</span>
              <span className={cn('ml-auto flex-none font-medium tabular-nums', WINDOW_TEXT[tone])}>
                {percent === null ? usageStatusText(reading) : `${percent}%`}
              </span>
            </div>
            {percent !== null && (
              <MeterTrack
                total={100}
                label={`${windowLabel(reading)} ${usageStatusText(reading)}`}
                parts={[{ key: 'used', value: percent, className: USAGE_FILL[tone] }]}
              />
            )}
            {reset && <span className="truncate text-caption text-(--text-3)">{reset}</span>}
          </div>
        )
      })}
    </div>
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
