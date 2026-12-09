import { z } from 'zod'
import { BUILT_IN_CONNECTORS, type BuiltInConnector } from '@ramu/shared/builtInConnectors'
import { ADMINISTER_REFUSAL } from '@ramu/shared/devicePermissions'
import { listenForCallback } from '../../connectors/callback'
import type { ConnectorService } from '../../connectors/service'
import type { RegisterHandlers } from '../types'

const id = z.uuid()
const slotId = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/)

/** Built-in connectors: listing is readable by paired devices; adding, keys and removal stay with who may administer. */
export const registerConnectorHandlers: RegisterHandlers = (ctx) => {
  const service = (): ConnectorService => {
    if (!ctx.connectors) throw new Error('Update this host for connectors')
    return ctx.connectors
  }
  const admin = () => {
    if (ctx.host.canAdministerIntegrations?.() !== true) throw new Error(ADMINISTER_REFUSAL)
    return service()
  }
  const changed = () => ctx.host.send('connectors:changed', null)
  const setEnabled = {
    args: z.tuple([id, z.boolean()]),
    run: (connectorId: string, enabled: boolean) => {
      const connector = admin().setEnabled(connectorId, enabled)
      changed()
      return connector
    },
  }
  return {
    'connectors.list': { args: z.tuple([]), run: () => service().list() },
    'connectors.available': { args: z.tuple([]), run: () => service().available() },
    'connectors.add': {
      args: z.tuple([z.enum(BUILT_IN_CONNECTORS)]),
      run: async (name: BuiltInConnector) => {
        const connector = await admin().add(name)
        changed()
        return connector
      },
    },
    'connectors.remove': {
      args: z.tuple([id]),
      run: async (connectorId: string) => {
        await admin().remove(connectorId)
        changed()
      },
    },
    'connectors.setEnabled': setEnabled,
    'connectors.setPart': {
      args: z.tuple([id, z.string().min(1).max(100), z.boolean()]),
      run: (connectorId: string, server: string, on: boolean) => {
        const connector = admin().setPart(connectorId, server, on)
        changed()
        return connector
      },
    },
    'connectors.setCredential': {
      args: z.tuple([
        id,
        slotId,
        z.object({
          token: z.string().max(16_000),
          fields: z.record(z.string().max(40), z.string().max(2000)).default({}),
        }),
        z.string().min(1).max(100).optional(),
      ]),
      run: async (
        connectorId: string,
        slot: string,
        value: { token: string; fields: Record<string, string> },
        identityId?: string,
      ) => {
        if (identityId && !ctx.identities?.settings().identities.some((identity) => identity.id === identityId))
          throw new Error('That identity is not on this host.')
        const connector = await admin().setCredential(connectorId, slot, value, identityId ?? null)
        changed()
        return connector
      },
    },
    'connectors.removeCredential': {
      args: z.tuple([id, slotId, z.string().min(1).max(100).optional()]),
      run: async (connectorId: string, slot: string, identityId?: string) => {
        const connector = await admin().removeCredential(connectorId, slot, identityId ?? null)
        changed()
        return connector
      },
    },
    'connectors.signIn': {
      args: z.tuple([
        id,
        slotId,
        z.object({
          clientId: z.string().trim().min(1).max(500),
          clientSecret: z.string().trim().max(500).optional(),
        }),
      ]),
      run: async (connectorId: string, slot: string, input: { clientId: string; clientSecret?: string }) => {
        const connectors = admin()
        const listener = await listenForCallback({
          service: connectors.list().find((entry) => entry.id === connectorId)?.label,
        })
        try {
          const started = await connectors.startSignIn(connectorId, slot, {
            ...input,
            redirectUri: listener.redirectUri,
          })
          listener.expect(started.state)
          void listener.received
            .then(({ state, code }) => connectors.completeSignIn(state, code))
            .then(changed, (error: Error) =>
              ctx.host.send('connectors:signInFailed', { connectorId, slot, message: error.message }),
            )
          return { url: started.url }
        } catch (error) {
          listener.stop()
          throw error
        }
      },
    },
    // Released phones read these before connectors had their own methods; plugins are gone, so they list nothing.
    'plugins.list': { args: z.tuple([]), run: () => [] },
    'plugins.themes': { args: z.tuple([]), run: () => [] },
    'plugins.languages': { args: z.tuple([]), run: () => [] },
    'plugins.setEnabled': setEnabled,
  }
}
