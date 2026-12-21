import type { PullRequestAutomation, PullRequestWatchStatus } from '@ramu/shared/types'
import { addressReviewsText, fixChecksText } from '@ramu/shared/pullRequestWatchText'
import { Switch } from '@/components/ui/switch'
import { t, useLanguage } from '../../i18n'

/** One watched pull request's two switches, each with where it stands. */
export function WatchSwitches({
  status,
  disabled,
  onChange,
}: {
  status: PullRequestWatchStatus
  disabled: boolean
  onChange: (kind: PullRequestAutomation, on: boolean) => void
}) {
  useLanguage()
  const { fixChecks, addressReviews } = status
  if (!fixChecks || !addressReviews) return null
  const fix = fixChecksText(fixChecks)
  const rows = [
    {
      kind: 'fixChecks' as const,
      title: t('Fix checks until green'),
      on: fixChecks.on,
      state: t(fix.text, fix.values),
      stopped: fixChecks.on && fixChecks.state === 'gave-up',
    },
    {
      kind: 'addressReviews' as const,
      title: t('Address review comments'),
      on: addressReviews.on,
      state: t(addressReviewsText(addressReviews)),
      stopped: addressReviews.on && addressReviews.paused,
    },
  ]
  return (
    <div className="flex flex-col gap-1">
      {rows.map((row) => (
        <label key={row.kind} className="flex items-center gap-2">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-control">{row.title}</span>
            <span className={`block truncate text-caption ${row.stopped ? 'text-bad' : 'text-muted-foreground'}`}>
              {row.state}
            </span>
          </span>
          <Switch
            size="sm"
            aria-label={row.title}
            checked={row.on}
            disabled={disabled}
            onCheckedChange={(on) => onChange(row.kind, on)}
          />
        </label>
      ))}
    </div>
  )
}
