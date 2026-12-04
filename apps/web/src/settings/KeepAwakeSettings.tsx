import { ToggleRow, type DraftProps } from './ToggleRow'

/** One shared host preference, available in System and Computer use, left out on hosts that cannot hold it. */
export function KeepAwakeSettings({ supported = true, ...props }: DraftProps & { supported?: boolean }) {
  if (!supported) return null
  return (
    <ToggleRow
      {...props}
      setting="keepAwake"
      title="Keep working while I’m away"
      description="Keeps this host awake while it is plugged in, and on battery while agents work, so threads and routines go on. The display can still turn off."
    />
  )
}
