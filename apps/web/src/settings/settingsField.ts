import { createContext, useContext } from 'react'
import type { SettingSchema } from '@ramu/shared/settingsCompatibility'

export const SettingsFieldContext = createContext<{
  path: string
  schema?: SettingSchema
  disabled: boolean
  mark: () => void
} | null>(null)
export const useSettingsField = () => useContext(SettingsFieldContext)

/**
 * Opens a thread of this computer from Settings, keeping Settings open beneath when it has unsaved changes; `has` says
 * whether the thread is on this computer. Absent outside the Settings panel.
 */
export const SettingsThreadContext = createContext<{
  open: (taskId: string) => void
  has: (taskId: string) => boolean
} | null>(null)

/**
 * The values Settings shows, for a row's own Reset: `value` is what the row shows, `defaultOf` the default the host
 * advertises (undefined when it names none) and `reset` puts that default back, saved like any other change. Absent
 * outside the Settings panel.
 */
export const SettingsDraftContext = createContext<{
  value: (path: string) => unknown
  defaultOf: (path: string) => unknown
  reset: (path: string) => void
} | null>(null)
