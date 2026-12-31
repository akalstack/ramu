/** A moment ahead, as the phone writes it: the time of day, with the date when it is not today. */
export function momentText(at: number, now = Date.now()): string {
  const date = new Date(at)
  const time: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }
  return date.toLocaleString(
    [],
    date.toDateString() === new Date(now).toDateString() ? time : { month: 'short', day: 'numeric', ...time },
  )
}
