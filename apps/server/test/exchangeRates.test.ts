import { afterEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ExchangeRateSource, parseRates } from '../src/providers/exchangeRates'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it('keeps only well-formed codes and positive rates, with the dollar itself at 1', () => {
  expect(parseRates({ date: '2026-12-02', rates: { IDR: 16_000, eur: 0.9, GBP: -1, JPY: 'x' } })).toEqual({
    date: '2026-12-02',
    rates: { IDR: 16_000, USD: 1 },
  })
  expect(parseRates({ rates: {} })).toBeNull()
})

it('reads once, keeps the copy for a day, and keeps the last good copy when a read fails', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rates-'))
  dirs.push(dir)
  let calls = 0
  let fail = false
  const fetcher = (async () => {
    calls++
    if (fail) throw new Error('offline')
    return new Response(JSON.stringify({ date: '2026-12-02', rates: { IDR: 16_000 } }))
  }) as typeof fetch
  const source = new ExchangeRateSource(join(dir, 'rates.json'), fetcher)
  expect((await source.current(1_000))?.rates.IDR).toBe(16_000)
  expect((await source.current(2_000))?.rates.IDR).toBe(16_000)
  expect(calls).toBe(1)
  fail = true
  const later = 2 * 86_400_000
  expect((await source.current(later))?.rates.IDR).toBe(16_000)
  // A new start reads the saved copy without asking the network first.
  const again = new ExchangeRateSource(join(dir, 'rates.json'), fetcher)
  expect((await again.current(3_000))?.rates.IDR).toBe(16_000)
})
