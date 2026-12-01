import type { AgentSettings } from './types'

/** Each access mode's name, as English translation keys, the same on the desktop and the phone. */
export const ACCESS_LABELS: Record<AgentSettings['access'], string> = {
  edits: 'Allow edits',
  auto: 'Auto',
  full: 'Full access',
}
