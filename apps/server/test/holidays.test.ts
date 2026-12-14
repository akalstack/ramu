import { expect, it } from 'vitest'
import { HolidayList, localeCountry } from '../src/background/holidays'

const store = () => {
  const state = new Map<string, unknown>()
  return {
    getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setAppState: (key: string, value: unknown) => void state.set(key, value),
  }
}

it("reads the country's holidays once, caches them and says when they arrived", async () => {
  const asked: string[] = []
  let updates = 0
  const list = new HolidayList(
    store(),
    () => 'SG',
    () => updates++,
    (async (url: string) => {
      asked.push(url)
      return new Response(JSON.stringify([{ date: '2026-12-25', localName: 'Natal' }]))
    }) as typeof fetch,
  )
  expect(list.check('2026-12-25')).toBe(false)
  await list.refresh(Date.parse('2026-12-01T00:00:00Z'))
  expect(list.check('2026-12-25')).toBe(true)
  expect(list.check('2026-12-24')).toBe(false)
  expect(updates).toBeGreaterThan(0)
  const before = asked.length
  await list.refresh(Date.parse('2026-12-02T00:00:00Z'))
  expect(asked.length).toBe(before)
  expect(asked.every((url) => url.startsWith('https://date.nager.at/api/v3/PublicHolidays/'))).toBe(true)
})

it("reads Indonesia's holidays and cuti bersama from its own list, and keeps the last copy when a read fails", async () => {
  const asked: string[] = []
  let down = false
  const list = new HolidayList(
    store(),
    () => 'ID',
    () => {},
    (async (url: string) => {
      asked.push(url)
      if (down) return new Response('', { status: 503 })
      const data = [
        { date: '2026-03-20', name: 'Idul Fitri', type: 'leave' },
        { date: '2026-03-21', name: 'Idul Fitri', type: 'holiday' },
      ]
      return new Response(JSON.stringify({ success: true, data }))
    }) as typeof fetch,
  )
  const now = Date.parse('2026-03-01T00:00:00Z')
  await list.refresh(now)
  expect(list.check('2026-03-20')).toBe(true)
  expect(asked[0]).toBe('https://tanggalmerah.upset.dev/api/holidays?year=2026')
  down = true
  expect(await list.days('ID', '2026', 0, now + 1000)).toEqual([
    { date: '2026-03-20', name: 'Idul Fitri', leave: true },
    { date: '2026-03-21', name: 'Idul Fitri', leave: false },
  ])
})

it('skips nothing when the host does not know the country', () => {
  const list = new HolidayList(
    store(),
    () => null,
    () => {},
    (() => {
      throw new Error('no fetch')
    }) as unknown as typeof fetch,
  )
  expect(list.check('2026-12-25')).toBe(false)
  expect(localeCountry('en-ID')).toBe('ID')
  expect(localeCountry('en')).toBeNull()
})
