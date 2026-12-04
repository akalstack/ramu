import { useEffect } from 'react'
import type { UiTelemetryFeature } from '@ramu/shared/telemetry'
import { useAppearance } from './appearance'
import { invoke } from './ipc'
import { isBuiltInTheme, useEffectiveTheme } from './theme/themes'
import { useComputers } from './workspace/computers'

/** Whether this computer's host shares usage; nothing is reported to it otherwise. */
let sharing = false

/** One use of a feature only the interface sees, counted by this computer's host while sharing is on. */
export function reportFeature(feature: UiTelemetryFeature) {
  if (sharing) void invoke('telemetry.count', feature).catch(() => {})
}

/**
 * Tells this computer's host the choices only the desktop knows (appearance, theme, how many hosts it lists) for the
 * daily snapshot, while the person shares usage.
 */
export function useUsageSharing(on: boolean) {
  const appearance = useAppearance()
  const theme = isBuiltInTheme(useEffectiveTheme().id) ? 'built_in' : 'custom'
  const hosts = useComputers()?.computers.filter((computer) => computer.status !== 'rejected').length
  useEffect(() => {
    sharing = on
    if (!on || hosts === undefined) return
    void invoke('telemetry.device', { appearance, theme, hosts }).catch(() => {})
  }, [on, appearance, theme, hosts])
}
