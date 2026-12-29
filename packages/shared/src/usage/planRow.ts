import type { TranslationValues } from '../i18n'
import { planName, providerName } from '../providers/providers'
import { assumesStandardSeat, dayRange, type PlanValue, type UnpricedPlan } from '../usageCost'

/** A plan in the usage page's list, in words: what it is and costs, whose, for which days, and whether it paid. */
export interface PlanRow {
  name: string
  /** The monthly price, which is never cut. */
  price?: string
  login?: string
  days: string
  /** What the price rests on, when the provider did not say which seat it is. */
  note?: string
  /** The saving or what is missing; without a known price, that. */
  outcome: string
  /** The work against the price, such as "19× its price". */
  multiple?: string
  /** The plan's cost for those days, and the work it did; the bar compares the two. */
  cost?: string
  work: string
  /** Null for a plan with no known price, which has nothing to compare. */
  bar: { paid: boolean; value: number; mark: number } | null
}

/** One plan's row, the same words in the same places on the desktop and the phone. `login` is null while not named. */
export function planRow(
  plan: PlanValue | UnpricedPlan,
  {
    login,
    locale,
    money,
    say,
  }: {
    login: string | null | undefined
    locale: string
    money: (usd: number) => string
    say: (text: string, values?: TranslationValues) => string
  },
): PlanRow {
  const base = {
    name: `${providerName(plan.provider)} ${plan.plan ? planName(plan.plan) : say('Subscription')}`,
    ...(login ? { login } : {}),
    days: dayRange(plan.from, plan.to, locale),
    work: say('Work at API prices {0}', { 0: money(plan.valueUsd) }),
  }
  if (!('planUsd' in plan)) return { ...base, outcome: say('No known plan price'), bar: null }
  const { planUsd, valueUsd, savedUsd, monthlyUsd } = plan
  const paid = savedUsd >= 0
  // A plan just short of its price never reads as having reached it.
  const times = planUsd > 0 ? (paid ? Math.round : Math.floor)((valueUsd / planUsd) * 10) / 10 : null
  const monthly = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Number.isInteger(monthlyUsd) ? 0 : 2,
    maximumFractionDigits: Number.isInteger(monthlyUsd) ? 0 : 2,
  }).format(monthlyUsd)
  // The bar runs to the larger of the two; the mark is the plan's cost.
  const end = Math.max(valueUsd, planUsd)
  const share = (part: number) => (end > 0 ? (part / end) * 100 : 0)
  return {
    ...base,
    price: say('{0}/mo', { 0: monthly }),
    ...(assumesStandardSeat(plan.provider, plan.plan) ? { note: say('Standard seat assumed') } : {}),
    outcome: paid ? say('Saved {0}', { 0: money(savedUsd) }) : say('{0} short', { 0: money(-savedUsd) }),
    ...(times === null
      ? {}
      : { multiple: say('{0}× its price', { 0: times.toLocaleString(locale, { maximumFractionDigits: 1 }) }) }),
    cost: say('Plan cost {0}', { 0: money(planUsd) }),
    bar: { paid, value: share(valueUsd), mark: share(planUsd) },
  }
}
