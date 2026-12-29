import { expect, it } from 'vitest'
import type { PlanValue } from '../src/usageCost'
import { translate } from '../src/i18n'
import { planRow } from '../src/usage/planRow'

const plan = (patch: Partial<PlanValue> = {}): PlanValue => ({
  provider: 'claude-code',
  accountId: 'default',
  plan: 'pro',
  monthlyUsd: 20,
  from: '2026-12-04',
  to: '2026-12-29',
  planUsd: 17.33,
  valueUsd: 329.39,
  savedUsd: 312.06,
  ...patch,
})
const words = (value: Parameters<typeof planRow>[0], login: string | null = null, locale = 'en-US') =>
  planRow(value, {
    login,
    locale,
    money: (usd) => `$${usd.toFixed(2)}`,
    say: (text, values) => translate(locale === 'id-ID' ? 'id' : 'en', text, values),
  })

it('says what a plan is, what it saved and the two amounts the bar compares', () => {
  const row = words(plan(), 'person@example.com')
  expect(row).toMatchObject({
    name: 'Claude Pro',
    price: '$20/mo',
    login: 'person@example.com',
    outcome: 'Saved $312.06',
    multiple: '19× its price',
    cost: 'Plan cost $17.33',
    work: 'Work at API prices $329.39',
  })
  expect(row.days).toMatch(/^Dec 4 . Dec 29$/)
  expect(row.bar).toMatchObject({ paid: true, value: 100 })
  expect(row.bar!.mark).toBeCloseTo(5.26, 2)
  expect(words(plan())).not.toHaveProperty('login')
})

it('says how much a plan is short, and never rounds it up to its price', () => {
  const row = words(plan({ planUsd: 20, valueUsd: 12.5, savedUsd: -7.5 }))
  expect(row).toMatchObject({ outcome: '$7.50 short', multiple: '0.6× its price', bar: { paid: false, mark: 100 } })
  expect(words(plan({ planUsd: 20, valueUsd: 19.99, savedUsd: -0.01 })).multiple).toBe('0.9× its price')
})

it('names a plan with no known price by its work alone', () => {
  const row = words({
    provider: 'codex',
    accountId: 'default',
    plan: null,
    valueUsd: 2,
    from: '2026-12-29',
    to: '2026-12-29',
  })
  expect(row).toMatchObject({ outcome: 'No known plan price', work: 'Work at API prices $2.00', bar: null })
  for (const part of ['price', 'cost', 'multiple']) expect(row).not.toHaveProperty(part)
})

it('reads in Indonesian, with its own number marks', () => {
  const row = words(plan({ planUsd: 20, valueUsd: 25, savedUsd: 5 }), null, 'id-ID')
  expect(row).toMatchObject({
    outcome: 'Hemat $5.00',
    multiple: '1,3× harganya',
    cost: 'Biaya paket $20.00',
    work: 'Kerja dengan harga API $25.00',
  })
})
