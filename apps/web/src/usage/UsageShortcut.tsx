import { providerName } from '@ramu/shared/providers/providers'
import type { AgentProvider, UsageReading } from '@ramu/shared/types'
import { limitsFirst, limitStanding, usageWarning, type UsageWarning } from '@ramu/shared/usageAcrossHosts'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Gauge } from '@/icons'
import { t, useLanguage } from '../i18n'
import { HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS, useHoverIntent } from '../lib/hoverIntent'
import { useModelLimits } from '../settings/modelLimits'
import { PlanLimitList, usePlanLimits, useVisibleUsage } from '../settings/Usage'
import { useHost } from '../workspace/HostProvider'

/** What is wrong in one line: "1 login at its limit, 2 logins close to their limit". */
export const usageWarningText = ({ reached, near }: Pick<UsageWarning, 'reached' | 'near'>): string =>
  [
    reached === 1 ? t('1 login at its limit') : reached ? t('{0} logins at their limit', { 0: reached }) : '',
    near === 1 ? t('1 login close to its limit') : near ? t('{0} logins close to their limit', { 0: near }) : '',
  ]
    .filter(Boolean)
    .join(', ')

/**
 * The gauge for Usage and limits, shown only while a login in use is close to or at its limit. Its dot, its description
 * and the card it opens on hover or focus all say the same thing, counted over every login on every connected host.
 */
export function UsageShortcut({ open, onClick }: { open: boolean; onClick: () => void }) {
  useLanguage()
  const hostId = useHost().id
  const hover = useHoverIntent(false, { onFocusToo: true })
  const { provider: peak } = useModelLimits()
  const now = Date.now()
  const standing = (login: { provider: AgentProvider; readings: readonly UsageReading[] }) =>
    limitStanding(login.readings, (readings) => peak(readings, login.provider), now)
  const inUse = useVisibleUsage()
  const own = usageWarning(
    [...new Set(inUse.map((reading) => reading.provider))].map((provider) => ({
      provider,
      standing: standing({ provider, readings: inUse }),
      hostIds: [hostId],
    })),
  )
  const limits = usePlanLimits(own !== null)
  if (!own) return null
  const every = limits.sections.flatMap((section) =>
    section.rows.map((row) => ({
      provider: section.provider,
      standing: standing(row),
      hostIds: row.places.map((place) => place.hostId),
    })),
  )
  // Until every login is read, or when a host cannot list them, the logins in use speak for themselves.
  const warning = usageWarning(every) ?? own
  const summary = usageWarningText(warning)
  return (
    <HoverCard open={hover.open} onOpenChange={hover.onOpenChange}>
      <HoverCardTrigger
        delay={HOVER_OPEN_DELAY_MS}
        closeDelay={HOVER_CLOSE_DELAY_MS}
        {...hover.triggerProps}
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn(
              'hosts-usage relative size-8 flex-none justify-center overflow-visible rounded-(--radius-row) border-transparent bg-transparent p-0 text-muted-foreground hover:bg-(--row-hover) hover:text-foreground',
              open && 'bg-(--selected) text-foreground hover:bg-(--selected)',
            )}
            aria-label={t('Usage and limits')}
            aria-pressed={open}
            aria-description={summary}
            // The card stands in for the tooltip an icon-only button shows by itself.
            title=""
            onClick={onClick}
          />
        }
      >
        <Gauge size={16} strokeWidth={1.6} />
        <span
          className={cn(
            'usage-warning pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full [box-shadow:0_0_0_2px_var(--window)]',
            warning.tone === 'bad' ? 'bg-bad' : 'bg-need',
          )}
          aria-hidden="true"
        />
      </HoverCardTrigger>
      <HoverCardContent
        side="top"
        align="start"
        sideOffset={6}
        className="usage-warning-card flex max-h-[min(28rem,70vh)] w-[22rem] max-w-[calc(100vw-24px)] flex-col gap-0 rounded-(--radius-m) p-0 ring-0 [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] [box-shadow:var(--shadow-float)]"
      >
        <div className="flex flex-none flex-col gap-1 px-3 pt-3 pb-2">
          <div className={cn('text-control font-semibold', warning.tone === 'bad' ? 'text-bad' : 'text-need')}>
            {summary}
          </div>
          {warning.withRoom.map((provider) => (
            <div key={provider} className="text-caption text-muted-foreground">
              {t('{0} still has a login with room. Choose it in the model picker to keep working.', {
                0: providerName(provider),
              })}
            </div>
          ))}
        </div>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-3 pb-3">
          <PlanLimitList limits={{ ...limits, sections: limitsFirst(limits.sections, standing) }} compact />
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}
