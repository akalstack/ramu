import { formatLocale, useLanguage } from '../i18n'
import { timeAgo } from '../Menu'
import { timeFormat } from '../views/agent/lib/format'

/** The one time format on transcript rows: how long ago, with the full date and time on hover. */
export function CardTime({ at }: { at: number }) {
  useLanguage()
  const date = new Date(at)
  return (
    <time
      className="flex-none text-caption text-muted-foreground tabular-nums"
      dateTime={date.toISOString()}
      title={timeFormat(formatLocale()).full.format(date)}
    >
      {timeAgo(at)}
    </time>
  )
}
