export { formatDuration } from '@ramu/shared/chat/agentActivity'

// Building an Intl formatter costs far more than using one, so each locale keeps its own.
const timeFormats = new Map<string, { time: Intl.DateTimeFormat; full: Intl.DateTimeFormat }>()
/** The cached time formats for a locale: clock time and the full date. */
export function timeFormat(locale: string) {
  let formats = timeFormats.get(locale)
  if (!formats)
    timeFormats.set(
      locale,
      (formats = {
        time: new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }),
        full: new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }),
      }),
    )
  return formats
}
