import { expect, it } from 'vitest'
import { clockFor } from '../src/chat/deviceClock'

const at = (day: number, hour: number, minute = 0) => new Date(2026, 9, day, hour, minute).getTime()
const now = at(10, 18)
const english = clockFor('en-US', true)

it('says AM or PM once when both ends share it', () => {
  expect(english.range(at(10, 9), at(10, 9, 24), now)).toBe('9:00–9:24 AM')
  expect(english.range(at(10, 11, 50), at(10, 12, 10), now)).toBe('11:50 AM–12:10 PM')
  // Some languages put it before the time.
  expect(clockFor('ko-KR', true).range(at(10, 9), at(10, 9, 24), now)).toBe('오전 9:00–9:24')
})

it('has none on a 24-hour clock, in the form of the language', () => {
  expect(clockFor('en-GB', false).range(at(10, 9), at(10, 9, 24), now)).toBe('09:00–09:24')
  expect(clockFor('id-ID', false).range(at(10, 9), at(10, 9, 24), now)).toBe('09.00–09.24')
})

it('names both days across midnight, and one that is not today once', () => {
  expect(english.range(at(9, 23, 50), at(10, 0, 10), now)).toBe('Oct 9, 11:50 PM – Oct 10, 12:10 AM')
  expect(clockFor('id-ID', false).range(at(9, 23, 50), at(10, 0, 10), now)).toBe('9 Okt, 23.50 – 10 Okt, 00.10')
  expect(english.range(at(9, 9), at(9, 9, 24), now)).toBe('Oct 9, 9:00–9:24 AM')
})
