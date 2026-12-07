import { useEffect, useState } from 'react'

/** Long enough to cover the gap between a turn's steps, short enough that a finished thread still settles promptly. */
const HOLD_MS = 1500

/** True while `active`, and briefly after: a turn's momentary stops should not read as stopping and starting. */
export function useHeld(active: boolean): boolean {
  const [held, setHeld] = useState(active)
  useEffect(() => {
    if (active) {
      setHeld(true)
      return
    }
    const timer = window.setTimeout(() => setHeld(false), HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [active])
  return active || held
}
