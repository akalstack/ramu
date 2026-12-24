import { useEffect } from 'react'
import { Platform } from 'react-native'
import Constants from 'expo-constants'
import { POSTHOG_HOST, telemetryKey } from '@ramu/shared/telemetry'
import { readAppearance, readTextSize, readUsageSharing, saveUsageSharing } from '../storage'
import { deviceFlag } from './deviceFlag'
import { secureRandom } from './secureRandom'
import {
  parseUsageState,
  phoneUsageBody,
  phoneUsageDue,
  switchedUsage,
  uuidFromBytes,
  type PhoneChoices,
  type PhoneUsageState,
} from './usageSharingModel'

/**
 * The PostHog key this build sends with: EXPO_PUBLIC_POSTHOG_KEY when it is a valid key, otherwise the Ramu project.
 * Empty in a browser, whose page talks to nobody but the person's hosts.
 */
export const PHONE_USAGE_KEY = Platform.OS === 'web' ? '' : telemetryKey(process.env.EXPO_PUBLIC_POSTHOG_KEY)
const SEND_TIMEOUT_MS = 10_000

let state: PhoneUsageState | null = null
const current = () => (state ??= parseUsageState(readUsageSharing()))
const write = (next: PhoneUsageState) => {
  state = next
  saveUsageSharing(JSON.stringify(next))
}
const sharing = deviceFlag(
  () => current().on,
  (on) => write(switchedUsage(on)),
)

export const setUsageSharing = sharing.set
/** Whether this phone shares anonymous usage. */
export const useUsageSharing = sharing.useValue

function choices(language: 'en' | 'id', hosts: number): PhoneChoices {
  const release = Constants.expoConfig?.extra?.releaseVersion
  return {
    version: typeof release === 'string' ? release : (Constants.expoConfig?.version ?? ''),
    platform: Platform.OS,
    appearance: readAppearance(),
    textSize: readTextSize(),
    language,
    hosts,
  }
}

/** The exact JSON this phone's next send would post. */
export const phoneUsagePreview = (language: 'en' | 'id', hosts: number) =>
  JSON.stringify(phoneUsageBody(PHONE_USAGE_KEY, current().installId, Date.now(), choices(language, hosts)), null, 2)

let sending = false
async function sendIfDue(language: 'en' | 'id', hosts: number) {
  const now = Date.now()
  if (sending || !phoneUsageDue(current(), PHONE_USAGE_KEY, now)) return
  sending = true
  try {
    let installId = current().installId
    if (!installId) {
      const random = await secureRandom()
      // A build without a secure random source has no install id to send under.
      if (!random) return
      installId = uuidFromBytes(random(16))
    }
    // Marked before sending, so a failed send waits a day instead of trying again at every launch.
    write({ ...current(), installId, lastSentAt: now })
    const body = phoneUsageBody(PHONE_USAGE_KEY, installId, now, choices(language, hosts))
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS)
    await fetch(`${POSTHOG_HOST}/batch/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
      .catch(() => {})
      .finally(() => clearTimeout(timer))
  } finally {
    sending = false
  }
}

/** Sends this phone's daily snapshot once the app is open, while the person shares usage. */
export function usePhoneUsageSharing(ready: boolean, language: 'en' | 'id', hosts: number) {
  const on = useUsageSharing()
  useEffect(() => {
    if (ready && on) void sendIfDue(language, hosts).catch(() => {})
  }, [ready, on, language, hosts])
}
