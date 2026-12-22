import { describe, expect, it } from 'vitest'
import { ADMINISTER_REFUSAL } from '@ramu/shared/devicePermissions'
import { registerMcpConnectorHandlers } from '../src/ipc/handlers/mcpConnectors'
import { registerPluginHandlers } from '../src/ipc/handlers/plugins'
import { registerProjectSetupHandlers } from '../src/ipc/handlers/projectSetup'
import type { RegisterHandlers } from '../src/ipc/types'

/**
 * Another computer's window reaches these calls, so each one that changes something refuses a device that may not
 * administer this host's integrations. A new method is refused here or listed as open to every paired device.
 */
const OPEN = new Set([
  'mcpConnectors.status',
  'mcpConnectors.found',
  'plugins.installed',
  'claudePlugins.list',
  'plugins.listings',
  'plugins.suggestions',
  'plugins.dismissSuggestion',
  // Released phones' reads, which list nothing.
  'plugins.list',
  'plugins.themes',
  'plugins.languages',
])

const context = {
  host: { canAdministerIntegrations: () => false, send: () => {} },
  workspace: { getAppState: (_key: string, fallback: unknown) => fallback, listProjects: () => [] },
} as unknown as Parameters<RegisterHandlers>[0]

const guarded = [registerMcpConnectorHandlers, registerPluginHandlers, registerProjectSetupHandlers]
  .flatMap((register) => Object.entries(register(context)))
  .filter(([method]) => /^(mcpConnectors|plugins|claudePlugins)\./.test(method) && !OPEN.has(method))

describe('connector and plugin administration', () => {
  it('covers the calls another computer can make', () => {
    const methods = guarded.map(([method]) => method)
    for (const method of ['mcpConnectors.turnOn', 'mcpConnectors.import', 'plugins.confirm', 'claudePlugins.remove'])
      expect(methods).toContain(method)
  })

  it.each(guarded)('%s refuses a device without Change settings', async (_method, handler) => {
    const { run } = handler as { run: (...args: unknown[]) => unknown }
    await expect(Promise.resolve().then(() => run('id', 'other', ['claude-code']))).rejects.toThrow(ADMINISTER_REFUSAL)
  })
})
