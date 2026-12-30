import { useViewOnly } from '../composer/useViewOnly'
import { useMayUse } from '../settings/DevicePermissions'

/**
 * Whether to offer the browser of the host this part of the window shows: the one rule for the panel's places, a typed
 * address, the command and links opened in Ramu. It is left out only where that host always refuses this device. A host
 * that is slow, offline or not set up yet still offers it, and the browser itself says what is wrong.
 */
export function useOffersBrowser(): boolean {
  const viewOnly = useViewOnly()
  const allowed = useMayUse('browser')
  return !viewOnly && allowed
}
