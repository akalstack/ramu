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
    () => 'ID',
    () => updates++,
    (async (url: string) => {
      asked.push(url)
      return new Response(JSON.stringify([{ date: '2026-12-25', name: 'Christmas' }]))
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
