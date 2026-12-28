import { ADMINISTER_BLOCK_NOTE, ADMINISTER_REFUSAL, type AdministerBlock } from '@ramu/shared/devicePermissions'
import type { ToolSettingsSection } from './openToolSettings'

/** What Customize tells the person about changes this device cannot make here. */
export type Notice = { kind: 'permission' } | { kind: 'note'; text: string }

/**
 * Why this device cannot change things on the page it is looking at, or null when it can. Memory
 * is changed by any device that is not view-only, skills need the Change settings permission; connectors, MCP servers and plugins also need an encrypted connection and full access, so a
 * browser on a plain-HTTP network address reads skills and changes them but only reads the rest.
 */
export function changeNotice({
  page,
  canAdminister,
  block,
  maySettings,
}: {
  page: ToolSettingsSection
  /** The host's answer; undefined until it has given one. */
  canAdminister: boolean | undefined
  block?: AdministerBlock
  maySettings: boolean
}): Notice | null {
  if (block === 'viewer') return { kind: 'note', text: ADMINISTER_BLOCK_NOTE.viewer }
  if (page === 'memory') return null
  if (!maySettings) return { kind: 'permission' }
  if (page === 'skills' || canAdminister !== false) return null
  return { kind: 'note', text: block ? ADMINISTER_BLOCK_NOTE[block] : ADMINISTER_REFUSAL }
}
