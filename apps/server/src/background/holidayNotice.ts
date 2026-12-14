import { DateTime } from 'luxon'
import type { HolidayNotice } from '@ramu/shared/types'
import type { Holiday, HolidayList } from './holidays'

/** A notice reads the list again after a day, so a moved or added holiday is in it. */
const NOTICE_MAX_AGE_MS = 24 * 60 * 60_000

/** The days a notice looks over: what is left of this week and all of next, or this month and the next. */
function noticeWindow(notice: HolidayNotice, today: DateTime): { start: DateTime; end: DateTime } {
  if (notice === 'week') return { start: today, end: today.plus({ weeks: 1 }).endOf('week') }
  const start = today.startOf('month')
  return { start, end: start.plus({ months: 1 }).endOf('month') }
}

const indonesian = (day: DateTime, format: string) => day.setLocale('id').toFormat(format)

function line(holiday: Holiday): string {
  const kind = holiday.leave ? 'cuti bersama' : 'hari libur nasional'
  return `- ${indonesian(DateTime.fromISO(holiday.date), 'EEE dd/MM')}: ${holiday.name} (${kind})`
}

/**
 * The WhatsApp text of a tanggal merah notice as of `today`, or null when no holiday in its window falls on a
 * weekday: one on a weekend changes nobody's week.
 */
export function holidayNoticeText(notice: HolidayNotice, holidays: Holiday[], today: DateTime): string | null {
  const window = noticeWindow(notice, today)
  const [from, to] = [window.start.toISODate()!, window.end.toISODate()!]
  const off = holidays
    .filter((day) => day.date >= from && day.date <= to && DateTime.fromISO(day.date).weekday <= 5)
    .sort((a, b) => a.date.localeCompare(b.date))
  if (!off.length) return null
  if (notice === 'week')
    return `📅 Ada tanggal merah pas hari kerja, minggu ini/depan:\n${off.map(line).join('\n')}\n\nAtur jadwal ya!`
  const months = [
    { at: window.start, label: 'bulan ini' },
    { at: window.end, label: 'bulan depan' },
  ].flatMap(({ at, label }) => {
    const days = off.filter((day) => day.date.startsWith(at.toFormat('yyyy-MM')))
    return days.length ? [`${indonesian(at, 'MMMM yyyy')} (${label})\n${days.map(line).join('\n')}`] : []
  })
  return `🗓️ Tanggal merah hari kerja bulan ini & bulan depan:\n\n${months.join('\n\n')}\n\nBuat rencana dari sekarang ya!`
}

/** Reads Indonesia's list and writes the notice for `now` in `zone`. Fails rather than call a missing list "none". */
export async function writeHolidayNotice(
  list: HolidayList,
  notice: HolidayNotice,
  zone: string,
  now: number,
): Promise<string | null> {
  const today = DateTime.fromMillis(now, { zone }).startOf('day')
  const { start, end } = noticeWindow(notice, today)
  const years = [...new Set([start.year, end.year])]
  const lists = await Promise.all(years.map((year) => list.days('ID', String(year), NOTICE_MAX_AGE_MS, now)))
  // Indonesia has holidays every year, so an empty list for this one is a broken source, not a quiet week.
  if (!lists[0]!.length) throw new Error(`Indonesia's holiday list for ${years[0]} is empty.`)
  return holidayNoticeText(notice, lists.flat(), today)
}
