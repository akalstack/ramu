import { LockOpen, Pencil, ShieldCheck } from '@/icons'
import type { AgentSettings } from '@ramu/shared/types'

/**
 * The mark for each access mode, one shape per mode so they tell apart at a glance and say what the mode allows: a
 * pencil for edits only, a shield for Auto (it still guards what it can't tell is routine), and an open lock for Full
 * access, with nothing held back. The same in the composer, its menu and setup, and on the phone.
 */
export const accessModeIcon = {
  edits: Pencil,
  auto: ShieldCheck,
  full: LockOpen,
} as const satisfies Record<AgentSettings['access'], unknown>
