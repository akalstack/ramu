import type { AgentProvider, UsageReading } from '@ramu/shared/types'
import { planName, providerName, unnamedLogin } from '@ramu/shared/providers/providers'
import { defaultLoginName } from '@ramu/shared/providers/accountLabel'
import { useAppSettings } from '../settings/AppSettings'
import { ALL_COSTS, type CostFilter } from '@ramu/shared/usageCost'
import { usageLeftPercent, usageTone } from '@ramu/shared/usage/presentation'
import { ChartColumn } from '@/icons'
import { t, useLanguage } from '../i18n'
import { ListRow, SectionList } from '../navigation/SectionLayout'
import { ProviderIcon } from '../models/ProviderIcon'
import { useModelLimits } from '../settings/modelLimits'
import { usageStatusText, useVisibleUsage, windowLabel } from '../settings/Usage'
import { CostPage, money, useCostView } from './CostPage'

/** The providers in the order every usage view uses, the subscription providers first. */
const ORDER: AgentProvider[] = ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity']

/** The limit each provider stands at, in provider order. */
function useProviderPeaks(all: UsageReading[]) {
  const limits = useModelLimits()
  return ORDER.flatMap((provider) => {
    const peak = limits.provider(all, provider)
    return peak ? [{ provider, peak }] : []
  })
}

/** How much room a window has left for the ring: a limited one or one with no percent is empty. */
const roomLeft = (reading: UsageReading) => usageLeftPercent(reading) ?? 0

const sameFilter = (a: CostFilter, b: CostFilter) => a.provider === b.provider && a.accountId === b.accountId

/**
 * Usage: the providers and their logins in the list, and in the center their plan limits now and what the work cost
 * over a period. Choosing a provider or login narrows the center to it. The list says each provider's state in one line
 * and a ring; the windows themselves are drawn once, in the center.
 */
export function UsageSection({ onClose }: { onClose?: () => void } = {}) {
  useLanguage()
  const { preferences } = useAppSettings()
  const usage = useCostView()
  const { limits, accounts, filter, change, view } = usage
  const peaks = useProviderPeaks(useVisibleUsage())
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
                trailing={peak && <UsageRing percent={roomLeft(peak)} tone={usageTone(peak)} size={14} />}
                selected={sameFilter(filter, whole)}
                onClick={() => choose(whole)}
              />
              {own.length > 1 &&
                own.map((account, index) => {
                  const choice: CostFilter = { provider, accountId: account.accountId }
                  const config = preferences.providerBinaries
                  const inConfig =
                    account.accountId === 'default' ||
                    !!config?.[provider]?.accounts?.some((entry) => entry.id === account.accountId)
                  // A login with no email to go by is numbered from its provider order, never shown by its raw id.
                  // Hidden, a login keeps only its place, as the plan limits list names it.
                  const name =
                    account.name && limits.reveal
                      ? account.name
                      : inConfig
                        ? defaultLoginName(config, provider, account.accountId, t, account.billed)
                        : unnamedLogin({ fallback: 'numbered', number: index + 1 }, t, account.billed)
                  return (
                    <ListRow
                      key={account.accountId}
                      // An empty icon slot puts the login's name under its provider's name.
                      icon={<span aria-hidden="true" />}
                      title={[name, account.plan ? planName(account.plan) : null].filter(Boolean).join(' · ')}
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
      <CostPage usage={usage} onClose={onClose} />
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
