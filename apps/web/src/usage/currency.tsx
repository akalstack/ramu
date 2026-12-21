// The currency this device shows costs in: one choice on the Cost page's menu and in Settings › Appearance, kept on the
// device, and the day's rates from a host. Every place that shows money reads it here, so they always agree.
import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  CURRENCY_CODES,
  CURRENCY_KEY,
  deviceKey,
  chosenCurrency,
  localCurrency,
  localMoney,
  type ExchangeRates,
} from '@ramu/shared/usageCost'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Dropdown } from '../Menu'
import { deviceStorage } from '../deviceStorage'
import { formatLocale, t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { useHost } from '../workspace/HostProvider'

const AUTOMATIC = 'auto'
// The desktop shell keeps only `ramu.*` device keys, so the bare key (CURRENCY_KEY, what the phone and older builds
// used) was dropped on restart. Read the prefixed key first, then the bare one a plain browser may still hold.
export const DEVICE_CURRENCY_KEY = deviceKey(CURRENCY_KEY)
const stored = () => deviceStorage.getItem(DEVICE_CURRENCY_KEY) ?? deviceStorage.getItem(CURRENCY_KEY)
const subscribe = (listener: () => void) =>
  deviceStorage.subscribe((key) => (key === DEVICE_CURRENCY_KEY || key === CURRENCY_KEY) && listener())
const regionCurrency = () => localCurrency(navigator.language || formatLocale())

/** Picks a currency, or the region's again with null. */
export function chooseCurrency(code: string | null) {
  deviceStorage.removeItem(CURRENCY_KEY)
  if (code) deviceStorage.setItem(DEVICE_CURRENCY_KEY, code)
  else deviceStorage.removeItem(DEVICE_CURRENCY_KEY)
}

// The day's rates per host, so each thread that opens shows its cost in place instead of asking again.
const ratesByHost = new Map<string, ExchangeRates | null>()

/**
 * The chosen currency and the day's rates from `hostId`. `local` gives an amount in that currency, or null when it is
 * dollars or has no rate.
 */
export function useCurrency(hostId: string | null) {
  const choice = useSyncExternalStore(subscribe, stored, stored)
  const currency = chosenCurrency(choice, navigator.language || formatLocale())
  const [rates, setRates] = useState<ExchangeRates | null>(() => (hostId && ratesByHost.get(hostId)) || null)
  useEffect(() => {
    if (!hostId) return
    setRates(ratesByHost.get(hostId) ?? null)
    if (ratesByHost.has(hostId)) return
    let live = true
    void invokeOn(hostId, 'usage.rates')
      .catch(() => null)
      .then((read) => {
        ratesByHost.set(hostId, read)
        if (live) setRates(read)
      })
    return () => {
      live = false
    }
  }, [hostId])
  const local = (usd: number) => localMoney(usd, currency, rates, formatLocale())
  return { currency, choose: chooseCurrency, rates, local }
}
export type Currency = ReturnType<typeof useCurrency>

/** Settings › Appearance › Currency: the same choice as the Cost page's menu, the region's by default. */
export function CurrencyRow() {
  useLanguage()
  const choice = useSyncExternalStore(subscribe, stored, stored)
  const { currency, rates } = useCurrency(useHost().id)
  // The choice is kept even when this host has no rate for it; costs then show in dollars, and a quiet note says so.
  const noRate = currency !== 'USD' && !!choice && rates !== null && !rates.rates[currency]
  return (
    <SettingsRow>
      <SettingsLabel
        title={t('Currency')}
        help={
          t(
            'Costs show in this currency where a host has today’s rate, else in US dollars. Saved on this device only.',
          ) +
          (noRate ? ' ' + t('No rate for {0} from this host today, so costs show in US dollars.', { 0: currency }) : '')
        }
      />
      <Dropdown
        label={t('Currency')}
        value={choice && /^[A-Z]{3}$/.test(choice) ? choice : AUTOMATIC}
        options={[
          { value: AUTOMATIC, label: t('Automatic (from region): {0}', { 0: regionCurrency() }) },
          ...CURRENCY_CODES.map((code) => ({ value: code, label: code })),
        ]}
        onChange={(value) => chooseCurrency(value === AUTOMATIC ? null : value)}
      />
    </SettingsRow>
  )
}
