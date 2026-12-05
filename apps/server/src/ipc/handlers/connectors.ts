import { z } from 'zod'
import { ADMINISTER_REFUSAL } from '@ramu/shared/devicePermissions'
import { BUILT_IN_CONNECTORS, type BuiltInConnector, type ConnectorScope } from '@ramu/shared/connectors'
import type { AgentProvider } from '@ramu/shared/types'
import { listenForCallback } from '../../connectors/callback'
import type { ConnectorService } from '../../connectors/service'
import { providerId } from '../schemas'
import type { RegisterHandlers } from '../types'

const id = z.uuid()
/** A full or short Git commit. */
const commit = z.string().regex(/^[0-9a-f]{7,64}$/)
const slotId = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/)
const source = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine((value) => !value.startsWith('-'), 'That is not a source.')
const scope: z.ZodType<ConnectorScope> = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('all') }),
  z.object({ kind: z.literal('project'), projectId: z.string().min(1).max(200) }),
  z.object({ kind: z.literal('identity'), identityId: z.string().min(1).max(200) }),
])
const providers = z.array(providerId).min(1).max(5)

/** Connectors: listing is readable by paired devices; installing, credentials and removal stay on the host. */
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
  return {
    'connectors.list': { args: z.tuple([]), run: () => service().list() },
    'connectors.indexes': { args: z.tuple([]), run: () => service().indexes() },
    'connectors.browse': {
      args: z.tuple([z.string().max(200).optional()]),
      run: (query?: string) => service().browse(query),
    },
    'connectors.stage': {
      args: z.tuple([
        z.object({
          source,
          ref: z.string().max(200).optional(),
          path: z.string().max(300).optional(),
          index: z.string().max(1000).optional(),
          commit: commit.optional(),
        }),
      ]),
      run: (input: { source: string; ref?: string; path?: string; index?: string; commit?: string }) =>
        admin().stage(input),
    },
    'connectors.cancel': { args: z.tuple([id]), run: (stageId: string) => service().cancel(stageId) },
    'connectors.confirm': {
      args: z.tuple([id, z.object({ scope, providers })]),
      run: async (stageId: string, options: { scope: ConnectorScope; providers: AgentProvider[] }) => {
        const installed = await admin().confirm(stageId, options)
        changed()
        return installed
      },
    },
    'connectors.updateReview': {
      args: z.tuple([id, commit.optional()]),
      run: (connectorId: string, pinned?: string) => admin().updateReview(connectorId, pinned),
    },
    'connectors.checkUpdates': {
      args: z.tuple([]),
      run: async () => {
        await admin().checkUpdates(true)
        changed()
        return service().list()
      },
    },
    'connectors.remove': {
      args: z.tuple([id]),
      run: async (connectorId: string) => {
        await admin().remove(connectorId)
        changed()
      },
    },
    'connectors.setUse': {
      args: z.tuple([id, z.object({ scope, providers })]),
      run: async (connectorId: string, use: { scope: ConnectorScope; providers: AgentProvider[] }) => {
        const connector = await admin().setUse(connectorId, use)
        changed()
        return connector
      },
    },
    'connectors.setEnabled': {
      args: z.tuple([id, z.boolean()]),
      run: (connectorId: string, enabled: boolean) => {
        const connector = admin().setEnabled(connectorId, enabled)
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
          sandbox: z.boolean(),
        }),
      ]),
      run: async (
        connectorId: string,
        slot: string,
        input: { clientId: string; clientSecret?: string; sandbox: boolean },
      ) => {
        const connectors = admin()
        const listener = await listenForCallback({ service: connectors.list().find((p) => p.id === connectorId)?.name })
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
    'connectors.setPart': {
      args: z.tuple([id, z.string().min(1).max(100), z.boolean()]),
      run: (connectorId: string, server: string, on: boolean) => {
        const connector = admin().setPart(connectorId, server, on)
        changed()
        return connector
      },
    },
    'connectors.addBuiltIn': {
      args: z.tuple([z.enum(BUILT_IN_CONNECTORS)]),
      run: async (name: BuiltInConnector) => {
        const connector = await admin().addBuiltIn(name)
        changed()
        return connector
      },
    },
    'connectors.addIndex': {
      args: z.tuple([source]),
      run: async (url: string) => {
        const indexes = await admin().addIndex(url)
        changed()
        return indexes
      },
    },
    'connectors.removeIndex': {
      args: z.tuple([z.string().min(1).max(1000)]),
      run: (url: string) => {
        const indexes = admin().removeIndex(url)
        changed()
        return indexes
      },
    },
    'connectors.dev': {
      args: z.tuple([z.string().min(1).max(1000)]),
      run: async (folder: string) => {
        const connector = await admin().dev(folder)
        changed()
        return connector
      },
    },
    'connectors.share': { args: z.tuple([id]), run: (connectorId: string) => admin().share(connectorId) },
    'connectors.dataSources': { args: z.tuple([]), run: () => service().dataSources() },
  }
}
