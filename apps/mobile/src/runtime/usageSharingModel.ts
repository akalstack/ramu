import { PREVIEW_INSTALL_ID, hostBucket, telemetryBody, telemetryDue, telemetryOs } from '@ramu/shared/telemetry'

/** This phone's usage sharing, kept on the phone: off until the person turns it on. */
export interface PhoneUsageState {
  on: boolean
  installId: string | null
  lastSentAt: number | null
}
export const PHONE_USAGE_OFF: PhoneUsageState = { on: false, installId: null, lastSentAt: null }

export function parseUsageState(text: string | null): PhoneUsageState {
  try {
    const value = JSON.parse(text ?? 'null') as Partial<PhoneUsageState> | null
    if (!value || value.on !== true) return PHONE_USAGE_OFF
    return {
      on: true,
      installId: typeof value.installId === 'string' ? value.installId : null,
      lastSentAt: typeof value.lastSentAt === 'number' ? value.lastSentAt : null,
    }
  } catch {
    return PHONE_USAGE_OFF
  }
}

/** Turning sharing off forgets the install id, so turning it on again starts as a new install. */
export const switchedUsage = (on: boolean): PhoneUsageState => ({ ...PHONE_USAGE_OFF, on })

/** A random (version 4) UUID from 16 secure random bytes. */
export function uuidFromBytes(bytes: Uint8Array): string {
  const b = Array.from(bytes.slice(0, 16))
  b[6] = (b[6]! & 0x0f) | 0x40
  b[8] = (b[8]! & 0x3f) | 0x80
  const hex = b.map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** The phone-only choices in the daily snapshot. */
export interface PhoneChoices {
  version: string
  platform: string
  appearance: 'system' | 'light' | 'dark'
  textSize: 'default' | 'large' | 'larger'
  language: 'en' | 'id'
  hosts: number
}

/** The body this phone posts: one `preferences` snapshot of its own choices. */
export function phoneUsageBody(apiKey: string, installId: string | null, at: number, choices: PhoneChoices) {
  return telemetryBody({
    apiKey,
    installId: installId ?? PREVIEW_INSTALL_ID,
    at,
    events: [
      {
        event: 'preferences',
        properties: {
          client: 'phone',
          app_version: choices.version,
          os: telemetryOs(choices.platform),
          appearance: choices.appearance,
          text_size: choices.textSize,
          language: choices.language,
          hosts: hostBucket(choices.hosts),
        },
      },
    ],
  })
}

/** Whether this phone sends now: sharing on, a key in this build, and a day since the last send. */
export const phoneUsageDue = (state: PhoneUsageState, apiKey: string, now: number) =>
  state.on && apiKey !== '' && telemetryDue(state.lastSentAt, now)
