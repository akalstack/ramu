import { z } from 'zod'
import { mergeMethods } from './helpers'
import { registerAgentHandlers } from './handlers/agent'
import { registerAsideHandlers } from './handlers/aside'
import { registerNextMessageHandlers } from './handlers/nextMessage'
import { registerThemeHandlers } from './handlers/theme'
import { registerBackgroundHandlers } from './handlers/background'
import { registerBrowserActivityHandlers } from './handlers/browserActivity'
import { registerComputerHandlers } from './handlers/computer'
import { registerHostBrowserHandlers } from './handlers/hostBrowser'
import { registerFileHandlers } from './handlers/files'
import { registerForgeHandlers } from './handlers/forge'
import { registerIssueHandlers } from './handlers/issues'
import { registerDeployHandlers } from './handlers/deploy'
import { registerCiHandlers } from './handlers/ci'
import { registerShipHandlers } from './handlers/ship'
import { registerGitHandlers } from './handlers/git'
import { registerMemoryHandlers } from './handlers/memory'
import { registerConnectorHandlers } from './handlers/connectors'
import { registerPluginHandlers } from './handlers/plugins'
import { registerIdentityHandlers } from './handlers/identities'
import { registerSettingsTransferHandlers } from './handlers/settingsTransfer'
import { registerToolSyncHandlers } from './handlers/toolSync'
import { registerRecordingHandlers } from './handlers/recordings'
import { registerToolAuditHandlers } from './handlers/toolAudit'
import { registerToolSuggestionHandlers } from './handlers/toolSuggestions'
import { registerAccountHandlers } from './handlers/account'
import { registerProviderHandlers } from './handlers/providers'
import { registerMcpConnectorHandlers } from './handlers/mcpConnectors'
import { registerProjectSetupHandlers } from './handlers/projectSetup'
import { registerReviewHandlers } from './handlers/reviews'
import { registerRoutineHandlers } from './handlers/routines'
import { registerAutonomyHandlers } from './handlers/autonomy'
import { registerArtifactHandlers } from './handlers/artifacts'
import { registerSearchHandlers } from './handlers/search'
import { registerSettingsHandlers } from './handlers/settings'
import { registerRuleHandlers } from './handlers/rules'
import { registerTerminalHandlers } from './handlers/terminals'
import { registerUiHandlers } from './handlers/ui'
import { registerThreadStartHandlers } from './handlers/threadStart'
import { registerThreadCardHandlers } from './handlers/threadCards'
import { registerThreadForkHandlers } from './handlers/threadForks'
import { registerChannelHandlers } from './handlers/channels'
import { registerWorkspaceHandlers } from './handlers/workspace'
import { registerCleanupHandlers } from './handlers/cleanup'
import { registerGoneQuietHandlers } from './handlers/goneQuiet'
import { registerProblemHandlers } from './handlers/problems'
import type { HandlerContext, MethodTable } from './types'
import { HOST_EXPORT_FORMATS, type HostExportFormat } from '@ramu/shared/interactiveExport'
import { withoutAssetBytes } from '@ramu/shared/interactive'

/** The renderer's method table: every handler group, merged. Method names are unique across groups. */
export const registerHandlers = (ctx: HandlerContext): MethodTable => {
  const base = mergeMethods(
    {
      'interactive.get': {
        args: z.tuple([z.string().min(1).max(200), z.string().uuid(), z.number().int().positive()]),
        run: (session: string, id: string, version: number) => {
          if (!ctx.interactive) throw new Error('Update this host for Interactive Content')
          // The page carries a Page's assets; its file list names them without a second copy of their bytes.
          return withoutAssetBytes(ctx.interactive.get(session, id, version))
        },
      },
      'interactive.list': {
        args: z.tuple([z.string().min(1).max(200)]),
        run: (session: string) => ctx.interactive?.list(session) ?? [],
      },
      'interactive.media': {
        args: z.tuple([z.string().min(1).max(200), z.string().uuid(), z.number().int().positive()]),
        run: (session: string, id: string, version: number) => {
          if (!ctx.interactive) throw new Error('Update this host for Interactive Content')
          // Reading the version first keeps another thread's media out of reach.
          ctx.interactive.get(session, id, version)
          const { wide, light } = ctx.interactive.media(id, version)
          return { wide, light }
        },
      },
      'interactive.export': {
        args: z.tuple([
          z.string().min(1).max(200),
          z.string().uuid(),
          z.number().int().positive(),
          z.enum(HOST_EXPORT_FORMATS),
        ]),
        run: (session: string, id: string, version: number, format: HostExportFormat) => {
          if (!ctx.interactive || !ctx.artifactExports) throw new Error('Update this host for exports.')
          return ctx.artifactExports.make(ctx.interactive.get(session, id, version), format)
        },
      },
      'interactive.restore': {
        args: z.tuple([z.string().min(1).max(200), z.string().uuid(), z.number().int().positive()]),
        run: (session: string, id: string, version: number) => {
          if (!ctx.interactive) throw new Error('Update this host for Interactive Content')
          return ctx.interactive.restore(session, id, version)
        },
      },
    },
    registerWorkspaceHandlers(ctx),
    registerCleanupHandlers(ctx),
    registerGoneQuietHandlers(ctx),
    registerAgentHandlers(ctx),
    registerAsideHandlers(ctx),
    registerNextMessageHandlers(ctx),
    registerThemeHandlers(ctx),
    registerGitHandlers(ctx),
    registerForgeHandlers(ctx),
    registerIssueHandlers(ctx),
    registerDeployHandlers(ctx),
    registerCiHandlers(ctx),
    registerShipHandlers(ctx),
    registerThreadCardHandlers(ctx),
    registerThreadForkHandlers(ctx),
    registerChannelHandlers(ctx),
    registerFileHandlers(ctx),
    registerSearchHandlers(ctx),
    registerReviewHandlers(ctx),
    registerTerminalHandlers(ctx),
    registerMemoryHandlers(ctx),
    registerConnectorHandlers(ctx),
    registerPluginHandlers(ctx),
    registerIdentityHandlers(ctx),
    registerSettingsTransferHandlers(ctx),
    registerToolSyncHandlers(ctx),
    registerRecordingHandlers(ctx),
    registerToolAuditHandlers(ctx),
    registerToolSuggestionHandlers(ctx),
    registerAccountHandlers(ctx),
    registerRuleHandlers(ctx),
    registerSettingsHandlers(ctx),
    registerProblemHandlers(ctx),
    registerProviderHandlers(ctx),
    registerMcpConnectorHandlers(ctx),
    registerProjectSetupHandlers(ctx),
    registerUiHandlers(ctx),
    registerBackgroundHandlers(ctx),
    registerBrowserActivityHandlers(ctx),
    registerHostBrowserHandlers(ctx),
    registerComputerHandlers(ctx),
    registerRoutineHandlers(ctx),
    registerAutonomyHandlers(ctx),
    registerArtifactHandlers(ctx),
  )
  // Composed from the methods above, so it runs them exactly as they run on their own. It wraps `tasks.setup`, so a
  // setup retried from the thread finishes a start that waited on it.
  const starts = registerThreadStartHandlers(base, () => ctx.host.send('workspace:changed', {}))
  return mergeMethods(Object.fromEntries(Object.entries(base).filter(([name]) => !Object.hasOwn(starts, name))), starts)
}
