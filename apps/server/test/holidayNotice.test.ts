import { DateTime } from 'luxon'
import { expect, it } from 'vitest'
import { holidayNoticeText, writeHolidayNotice } from '../src/background/holidayNotice'
import { HolidayList, type Holiday } from '../src/background/holidays'

const day = (date: string, name = 'Libur', leave = false): Holiday => ({ date, name, leave })
const on = (date: string) => DateTime.fromISO(date, { zone: 'Asia/Jakarta' })
const dates = (text: string | null) => [...(text ?? '').matchAll(/(\d\d\/\d\d):/g)].map((match) => match[1])

it('looks over the rest of this week and all of the next', () => {
  const holidays = ['2026-08-11', '2026-08-12', '2026-08-21', '2026-08-24'].map((date) => day(date))
  // Wednesday 12 August: yesterday is over, and the week after next is not looked at yet.
  expect(dates(holidayNoticeText('week', holidays, on('2026-08-12')))).toEqual(['12/08', '21/08'])
})

it('looks over this month and the next, under a heading for each, into a new year', () => {
  const text = holidayNoticeText(
    'month',
    [day('2027-01-01', 'Tahun Baru'), day('2026-12-25', 'Hari Raya Natal'), day('2027-02-01', 'Di luar jendela')],
    on('2026-12-01'),
  )
  expect(text).toBe(
    '🗓️ Tanggal merah hari kerja bulan ini & bulan depan:\n\n' +
      'Desember 2026 (bulan ini)\n- Jum 25/12: Hari Raya Natal (hari libur nasional)\n\n' +
      'Januari 2027 (bulan depan)\n- Jum 01/01: Tahun Baru (hari libur nasional)\n\n' +
      'Buat rencana dari sekarang ya!',
  )
})

it('lists cuti bersama beside holidays, and only days that fall on a weekday', () => {
  const text = holidayNoticeText(
    'week',
    [
      day('2026-03-20', 'Idul Fitri', true),
      day('2026-03-21', 'Idul Fitri'),
      day('2026-03-22', 'Idul Fitri'),
      day('2026-03-19', 'Nyepi'),
    ],
    on('2026-03-16'),
  )
  expect(text).toBe(
    '📅 Ada tanggal merah pas hari kerja, minggu ini/depan:\n' +
      '- Kam 19/03: Nyepi (hari libur nasional)\n- Jum 20/03: Idul Fitri (cuti bersama)\n\nAtur jadwal ya!',
  )
})

it('says nothing when no weekday is off', () => {
  expect(holidayNoticeText('week', [day('2026-08-22')], on('2026-08-17'))).toBeNull()
  expect(holidayNoticeText('month', [], on('2026-07-01'))).toBeNull()
})

const listFrom = (years: Record<string, unknown[] | number>) => {
  const state = new Map<string, unknown>()
  return new HolidayList(
    {
      getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
      setAppState: (key: string, value: unknown) => void state.set(key, value),
    },
    () => null,
    () => {},
    (async (url: string) => {
      const answer = years[new URL(url).searchParams.get('year')!] ?? 404
      return typeof answer === 'number'
        ? new Response('{}', { status: answer })
        : new Response(JSON.stringify({ success: true, data: answer }))
    }) as typeof fetch,
  )
}
const at = (iso: string) => Date.parse(iso)

it("reads Indonesia's list for each year the window touches, in the routine's zone", async () => {
  const answers: Record<string, unknown[] | number> = {
    '2026': [{ date: '2026-12-31', name: 'Cuti akhir tahun', type: 'leave' }],
    '2027': [{ date: '2027-01-01', name: 'Tahun Baru', type: 'holiday' }],
  }
  // Still Sunday 27 December in UTC, already Monday 28 in Jakarta.
  const text = await writeHolidayNotice(listFrom(answers), 'week', 'Asia/Jakarta', at('2026-12-27T17:30:00Z'))
  expect(dates(text)).toEqual(['31/12', '01/01'])
})

it('takes a year not published yet as empty, but fails rather than call an unread list a quiet week', async () => {
  const thisYear = [{ date: '2026-12-25', name: 'Natal', type: 'holiday' }]
  const now = at('2026-12-01T01:00:00Z')
  expect(dates(await writeHolidayNotice(listFrom({ '2026': thisYear }), 'month', 'Asia/Jakarta', now))).toEqual([
    '25/12',
  ])
  await expect(writeHolidayNotice(listFrom({ '2026': 500 }), 'week', 'Asia/Jakarta', now)).rejects.toThrow('500')
  await expect(writeHolidayNotice(listFrom({}), 'week', 'Asia/Jakarta', now)).rejects.toThrow('empty')
})
