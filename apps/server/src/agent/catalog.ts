import { modelLegacyMetadata } from '../providers/modelLifecycle'
import { modelContextWindow } from '../providers/modelContext'
import type { Query } from '@anthropic-ai/claude-agent-sdk'
import { providerAccountOrder, providerName, type ProviderConfiguration } from '@ramu/shared/providers/providers'
import type { AgentModel, AgentProvider, ProviderCatalog } from '@ramu/shared/types'
import { acpModels } from '../providers/acp'
import { providerAdapter } from '../providers/adapters'
import { grokCommandLogin, providerAccountId, providerEnvironment } from '../providers/providerBinaries'
import { cursorModels } from '../providers/cursor'
import { codexModels } from '../providers/codex'
import { InputQueue } from './inputQueue'
import { ownedEnvironment } from './processOwners'
import { claudeDefaultEffort } from './settings'
import type { QueryFn } from './types'
import { errorMessage, timeout } from './util'

/** How long one provider may take to list its models: the list waits for the slowest, and a phone gives up on it at 45 s. */
const DISCOVERY_LIMIT_MS = 30_000

/** What catalog discovery needs from the service. */
export interface CatalogSource {
  providerOff(provider: AgentProvider): boolean
  providerQuery: QueryFn
  providerConfiguration?: () => ProviderConfiguration | undefined
}

/**
 * Discovery runs when the app starts. Antigravity's runtime opens Google's sign-in page by itself when it starts without
 * a login, so models are listed only once it has one; until then the catalog says to sign in.
 */
async function signedInAcpModels(provider: 'antigravity') {
  const state = await providerAdapter(provider)
    .signInState('', providerEnvironment(provider))
    .catch(() => ({ signedIn: false }))
  if (!state.signedIn) throw new Error(`Sign in to ${providerName(provider)} to see its models.`)
  return acpModels(provider)
}

/**
 * Grok Build's models for one login: the SDK's, or the `grok` command's for a login that connects through it.
 */
export const grokBuildModels = (accountId = providerAccountId('cursor')) =>
  grokCommandLogin(accountId) ? acpModels('cursor', accountId) : cursorModels(accountId)

/** Fixed catalogs for the fake-agent test mode. */
export function fakeCatalogs(): ProviderCatalog[] {
  return [
    {
      provider: 'claude-code',
      models: [
        {
          provider: 'claude-code',
          id: 'fake-claude',
          name: 'Claude (test)',
          efforts: ['low', 'medium', 'high'],
          defaultEffort: 'medium',
          isDefault: true,
        },
      ],
    },
    ...(['opencode', 'cursor', 'antigravity'] as const).map((provider): ProviderCatalog => ({
      provider,
      models: [
        {
          provider,
          id: `fake-${provider}`,
          name: `${providerName(provider)} (test)`,
          efforts: [],
          defaultEffort: null,
          isDefault: true,
        },
      ],
    })),
    {
      provider: 'codex',
      models: [
        {
          provider: 'codex',
          id: 'fake-codex',
          name: 'Codex (test)',
          efforts: ['low', 'medium', 'high'],
          defaultEffort: 'medium',
          isDefault: true,
        },
      ],
    },
  ]
}

/** Reads Claude Code's offered models for one login (using its isolated CLAUDE_CONFIG_DIR when non-default). */
export async function claudeModels(
  providerQuery: QueryFn,
  accountId?: string,
  config?: ProviderConfiguration,
): Promise<AgentModel[]> {
  const input = new InputQueue()
  let query: Query | undefined
  try {
    const env = ownedEnvironment(providerEnvironment('claude-code', config, accountId))
    query = providerQuery({ prompt: input, options: { permissionMode: 'default', env } })
    const models = await timeout(
      query.supportedModels(),
      20_000,
      'Claude model discovery timed out. Check the Claude Code installation and login.',
    )
    const concreteModels = models.filter(
      (m) => m.value.toLowerCase() !== 'default' && !/^default\b/i.test(m.displayName),
    )
    if (!concreteModels.length)
      throw new Error('Claude Code returned no models. Check your Claude login or subscription.')
    return concreteModels.map((m, i) => ({
      provider: 'claude-code',
      id: m.value,
      name: m.displayName,
      ...modelLegacyMetadata(m),
      ...(modelContextWindow(m) ? { contextWindow: modelContextWindow(m) } : {}),
      efforts: m.supportedEffortLevels ?? [],
      defaultEffort: claudeDefaultEffort(m.supportedEffortLevels ?? []),
      // Claude's fast mode, offered as the same Standard and Fast choice Codex has.
      ...(m.supportsFastMode ? { serviceTiers: ['standard', 'fast'] } : {}),
      isDefault: i === 0,
    }))
  } finally {
    input.close()
    query?.close()
  }
}

/** Asks every enabled provider for its models; a provider that fails is listed with its error. */
export function discoverCatalogs({
  providerOff,
  providerQuery,
  providerConfiguration,
}: CatalogSource): Promise<ProviderCatalog[]> {
  const listed = (provider: AgentProvider, models: () => Promise<AgentModel[]>): Promise<ProviderCatalog> =>
    providerOff(provider)
      ? Promise.resolve({ provider, models: [] })
      : timeout(
          models(),
          DISCOVERY_LIMIT_MS,
          `${providerName(provider)} took too long to list its models. Try again in a moment.`,
        ).then(
          (models) => ({ provider, models }),
          (error: unknown) => ({ provider, models: [], error: errorMessage(error) }),
        )
  return Promise.all([
    listed('claude-code', async () => {
      const config = providerConfiguration?.()
      const active = providerAccountId('claude-code')
      const ordered = providerAccountOrder(config, 'claude-code')
      let lastError: unknown
      for (const accountId of [active, ...ordered.filter((id) => id !== active)]) {
        try {
          return await claudeModels(providerQuery, accountId, config)
        } catch (error) {
          lastError = error
        }
      }
      throw lastError
    }),
    listed('cursor', () => grokBuildModels()),
    listed('antigravity', () => signedInAcpModels('antigravity')),
    listed('opencode', () => acpModels('opencode')),
    listed('codex', () => codexModels()),
  ])
}
