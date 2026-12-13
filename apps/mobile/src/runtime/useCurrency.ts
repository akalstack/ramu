// The currency this phone shows costs in: one choice on the Cost page and in Settings › Appearance, kept on the phone,
// and the day's rates from an online host. Every place that shows money reads it here, so they always agree.
import { useEffect, useState } from 'react'
import { CURRENCY_KEY, chosenCurrency, localMoney, type ExchangeRates } from '@ramu/shared/usageCost'
import { useStore } from './store'

/** The locale the phone's region is read from, for the automatic choice. */
export const regionLocale = () => Intl.DateTimeFormat().resolvedOptions().locale

// The day's rates per host, so each thread's details show its cost at once instead of asking again.
const ratesByHost = new Map<string, ExchangeRates | null>()

/**
 * The chosen currency and the day's rates from an online host (`hostId` when given). `local` gives an amount in that
 * currency, or null when it is dollars or has no rate.
 */
export function useCurrency(locale: string, hostId?: string) {
  const store = useStore()
  const currency = chosenCurrency(store.drafts[CURRENCY_KEY], regionLocale())
  const host =
    hostId && store.isOnline(hostId)
      ? hostId
      : (store.computers.find((computer) => store.isOnline(computer.id))?.id ?? null)
  const [rates, setRates] = useState<ExchangeRates | null>(() => (host && ratesByHost.get(host)) || null)
  useEffect(() => {
    if (!host) return
    setRates(ratesByHost.get(host) ?? null)
    if (ratesByHost.has(host)) return
    let live = true
    void (store.invoke(host, 'usage.rates') as Promise<ExchangeRates | null>)
      .catch(() => null)
      .then((read) => {
        ratesByHost.set(host, read)
        if (live) setRates(read)
      })
    return () => {
      live = false
    }
  }, [host]) // eslint-disable-line react-hooks/exhaustive-deps -- read again only for another host
  return {
    currency,
    rates,
    local: (usd: number) => localMoney(usd, currency, rates, locale),
    /** Picks a currency, or the region's again with null. */
    choose: (code: string | null) => store.setDraft(CURRENCY_KEY, code ?? ''),
  }
}
