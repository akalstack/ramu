import { administerRefusal, type AdministerBlock } from '@ramu/shared/devicePermissions'
import type { RuntimeHost } from './types'

/**
 * Refuses a call that sets up this host's accounts, keys or connections unless the caller may, with the reason that
 * applies to it (view-only, an unencrypted connection, a missing permission), so the screen that shows the error says
 * what to change instead of the general rule.
 */
export function assertAdminister(host: Pick<RuntimeHost, 'canAdministerIntegrations' | 'administerBlock'>): void {
  if (host.canAdministerIntegrations?.() !== true) throw new Error(administerRefusal(host.administerBlock?.()))
}

/** The reason a status reply carries next to its `canAdminister`, left out when there is none. */
export function administerBlockField(host: Pick<RuntimeHost, 'administerBlock'>): {
  administerBlock?: AdministerBlock
} {
  const block = host.administerBlock?.() ?? null
  return block ? { administerBlock: block } : {}
}
