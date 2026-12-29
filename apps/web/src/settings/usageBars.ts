import type { AgentProvider, UsageReading } from '@ramu/shared/types'
import { providerEnabled, startingAccountId } from '@ramu/shared/providers/providers'
import { loginsAcrossHosts, type HostLogins } from '@ramu/shared/usageAcrossHosts'
import { usagePercent } from '@ramu/shared/usage/presentation'
import type { ShownModel } from '../models/shownModel'
import type { useModelLimits } from './modelLimits'

/** One bar of the status bar's plan meter. */
export interface UsageBarEntry {
  key: string
  provider: AgentProvider
  /** The limit the bar shows. */
  peak: UsageReading
  /** Every limit of the login, for the tooltip. */
  readings: UsageReading[]
  /** The login of a message box on screen, as that box's host knows it; null for a provider nothing on screen uses. */
  login: { hostId: string; accountId: string } | null
  /** Several logins of the provider are on screen, so each bar says which one it is. */
  marked: boolean
}

interface LoginOnScreen {
  login: { hostId: string; accountId: string }
  readings: UsageReading[]
  models: string[]
}

/** The limit closest to running out, whatever order the readings came in. */
const closest = (readings: readonly UsageReading[]): UsageReading | undefined =>
  [...readings].sort(
    (a, b) =>
      Number(b.status === 'limited') - Number(a.status === 'limited') ||
      (usagePercent(b) ?? -1) - (usagePercent(a) ?? -1) ||
      (b.resetsAt ?? 0) - (a.resetsAt ?? 0) ||
      `${a.window}\0${a.scope ?? ''}`.localeCompare(`${b.window}\0${b.scope ?? ''}`),
  )[0]

/**
 * The bars of the plan meter, in provider order: one for each login a message box on screen uses, the main pane's
 * first, and one for every other signed-in provider. A login used in both panes, or signed in on both hosts, is one
 * bar, at the limit closest to running out for any of the models it is used with.
 */
export function usageBars({
  order,
  shown,
  hosts,
  selected,
  limits,
}: {
  order: readonly AgentProvider[]
  shown: readonly ShownModel[]
  /** The hosts of the message boxes on screen, with all their logins. */
  hosts: readonly HostLogins[]
  /** Readings of the login each provider uses on the host being worked on. */
  selected: readonly UsageReading[]
  limits: Pick<ReturnType<typeof useModelLimits>, 'model' | 'provider'>
}): UsageBarEntry[] {
  const known = loginsAcrossHosts(hosts)
  return order.flatMap((provider): UsageBarEntry[] => {
    const logins = new Map<string, LoginOnScreen>()
    for (const box of shown) {
      const host = hosts.find((entry) => entry.hostId === box.hostId)
      if (box.provider !== provider || !host || !providerEnabled(host.config, provider)) continue
      const accountId = startingAccountId(host.config, provider, box.accountId)
      const found = known.find(
        (login) =>
          login.provider === provider &&
          login.places.some((place) => place.hostId === box.hostId && place.accountId === accountId),
      )
      const place = found?.places[0] ?? { hostId: box.hostId, accountId }
      const key = `${provider}/${place.hostId}/${place.accountId}`
      const entry: LoginOnScreen = logins.get(key) ?? {
        login: { hostId: box.hostId, accountId },
        // Account ids are a host's own; here every reading is the one login's, whichever host took it.
        readings: (found?.readings ?? []).map(({ accountId: _own, ...reading }) => reading),
        models: [],
      }
      entry.models.push(box.model ?? '')
      logins.set(key, entry)
    }
    const bars = [...logins].flatMap(([key, { login, readings, models }]): UsageBarEntry[] => {
      const peak =
        closest(models.flatMap((model) => limits.model(readings, provider, model) ?? [])) ??
        limits.provider(readings, provider)
      return peak ? [{ key, provider, peak, readings, login, marked: logins.size > 1 }] : []
    })
    if (bars.length) return bars
    const readings = selected.filter((reading) => reading.provider === provider)
    const peak = limits.provider(readings, provider)
    return peak ? [{ key: provider, provider, peak, readings, login: null, marked: false }] : []
  })
}

/**
 * Which bars there is room for. Those of providers nothing on screen uses make room first, the last one first. The
 * ones on screen always stay; `tight` says even they need their graphic left out.
 */
export function barsWithRoom(
  bars: readonly { width: number; onScreen: boolean }[],
  room: number,
  gap: number,
): { kept: boolean[]; tight: boolean } {
  const kept = bars.map(() => true)
  const total = () =>
    bars.reduce((sum, bar, index) => sum + (kept[index] ? bar.width : 0), 0) +
    gap * Math.max(0, kept.filter(Boolean).length - 1)
  for (let index = bars.length - 1; index >= 0 && total() > room; index--)
    if (!bars[index]!.onScreen) kept[index] = false
  return { kept, tight: total() > room }
}
