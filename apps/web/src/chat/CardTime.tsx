import { deviceClock } from '@ramu/shared/chat/deviceClock'
import { useLanguage } from '../i18n'
import { timeAgo } from '../Menu'

/** The one time format on transcript rows: how long ago, with the full date and time on hover. */
export function CardTime({ at }: { at: number }) {
  const language = useLanguage()
  const date = new Date(at)
  return (
    <time
      className="flex-none text-caption text-muted-foreground tabular-nums"
      dateTime={date.toISOString()}
      title={deviceClock(language).full(at)}
    >
      {timeAgo(at)}
    </time>
  )
}
