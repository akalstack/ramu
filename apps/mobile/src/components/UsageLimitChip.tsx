import { useState } from 'react'
import { Gauge } from 'lucide-react-native'
import type { UsageReading } from '@ramu/shared/types'
import { providerName } from '@ramu/shared/providers/providers'
import { nearLimit, ownPeak } from '@ramu/shared/providers/routing'
import { usageTone, usageWindow } from '@ramu/shared/usage/presentation'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { useAccountUsage } from '../runtime/useAccountUsage'
import type { ModelChoice } from './Composer'
import { PlanUsageSheet } from './PlanUsage'
import { Chip } from './ui'

/**
 * The limit the next message's login and model are near, by the desktop chip's rule, or null when none is, the host is
 * unreachable or Show usage limits is off.
 */
export function useNearLimit(computerId: string, choice: ModelChoice, enabled: boolean): UsageReading | null {
  const store = useStore()
  const preferences = store.appPreferences[computerId]
  const on = enabled && !!preferences && preferences.showUsageLimits !== false && store.isOnline(computerId)
  const usage = useAccountUsage(computerId, on)
  if (!on) return null
  const peak = ownPeak(
    usage,
    { provider: choice.provider, model: choice.model, accountId: choice.settings?.accountId },
    preferences.providerBinaries,
    store.catalogs[computerId] ?? [],
  )
  return peak && nearLimit(peak) ? peak : null
}

/** Above the message box before a limit is reached, as on the desktop; a tap shows every window and when it resets. */
export function UsageLimitChip({
  computerId,
  choice,
  reading,
}: {
  computerId: string
  choice: ModelChoice
  reading: UsageReading
}) {
  const say = useSay()
  const { language } = useStore()
  const [open, setOpen] = useState(false)
  const label = `${providerName(reading.provider)} ${usageWindow(reading, true, language)} ${
    reading.status === 'limited' ? say('limited') : `${Math.round(reading.usedPercent)}%`
  }`
  return (
    <>
      <Chip
        small
        icon={Gauge}
        tone={usageTone(reading) === 'bad' ? 'bad' : 'warn'}
        label={label}
        maxLabelWidth={240}
        accessibilityHint={say('Plan usage')}
        onPress={() => setOpen(true)}
      />
      <PlanUsageSheet
        hosts={[computerId]}
        open={open}
        onClose={() => setOpen(false)}
        provider={choice.provider}
        accountId={choice.settings?.accountId}
      />
    </>
  )
}
