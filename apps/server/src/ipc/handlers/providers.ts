import { administerBlockField, assertAdminister } from '../administer'
import { z } from 'zod'
import {
  shownPlanReadings,
  type LoginMethod,
  type ProviderConfiguration,
  type ProviderStatus,
} from '@ramu/shared/providers/providers'
import { claudeAdvisorModel } from '../../agent/advisor'
import { providerBinaries } from '../preferences'
import { agentSettings, id, relPath } from '../schemas'
import type { RegisterHandlers } from '../types'
import { MAX_API_KEY_LENGTH } from '@ramu/shared/providers/apiKeys'
import { MAX_COST_DAYS, threadCost } from '@ramu/shared/usageCost'
import { costReport } from '../../agent/costReport'
import { StaleRead } from '../../background/staleRead'
import { signalKey } from '../../providers/modelSignals'
import { ExchangeRateSource } from '../../providers/exchangeRates'
import { join } from 'node:path'
import {
  ANTIGRAVITY_SIGN_IN_METHODS,
  ENVIRONMENT_SCOPES,
  antigravityKeyName,
  type AntigravitySignIn,
  type ProviderEnvironmentValues,
} from '@ramu/shared/providers/environment'

const environmentValues = z.partialRecord(
  z.enum(ENVIRONMENT_SCOPES as [string, ...string[]]),
  z.array(z.object({ key: z.string().max(128), value: z.string().max(32 * 1024) })).max(500),
)

const cloudField = z
  .string()
  .max(128)
  .regex(/^[A-Za-z0-9._:-]*$/)
  .optional()
const antigravitySignIn = z.object({
  method: z.enum(ANTIGRAVITY_SIGN_IN_METHODS),
  apiKey: z.string().max(512).optional(),
  gcpProject: cloudField,
  gcpLocation: cloudField,
})

/** Provider sign-in and updates, plus usage limits and provider-specific helpers. */
export const registerProviderHandlers: RegisterHandlers = (ctx) => {
  const { host, environment, apiKeys, providers, usage, agents, accountUsage, usageConfigurationChanged } = ctx
  const exchangeRates = new ExchangeRateSource(join(host.userData, 'exchange-rates.json'))
  // Asking every provider's program can take many seconds, and what a thread cost barely depends on it.
  const lastStatuses = new StaleRead(() => providers.status().catch(() => [] as ProviderStatus[]), {
    freshMs: 0,
    lateMs: 300,
  })
  // Model prices, and plans and API keys as the logins report them; without a status, every login counts as a
  // subscription.
  const valuing = async (): Promise<Pick<Parameters<typeof costReport>[0], 'price' | 'login'>> => {
    const signals = agents.modelSignals?.() ?? {}
    const statuses = await lastStatuses.get()
    return {
      price: (_provider, model) => signals[signalKey(model)]?.price ?? null,
      login: (provider, accountId) => {
        const signIn = statuses.find((status) => status.provider === provider)?.signIn?.[accountId]
        return {
          billed: signIn?.apiKey === true,
          plan: signIn?.plan ?? null,
          ...(signIn?.email ? { name: signIn.email } : {}),
        }
      },
    }
  }
  return {
    'providers.status': {
      args: z.tuple([providerBinaries.optional(), z.boolean().optional(), z.boolean().optional()]),
      run: (config?: ProviderConfiguration, latest?: boolean, refresh?: boolean) =>
        providers.status(config, latest, true, refresh),
    },
    'providers.statusOf': {
      args: z.tuple([agentSettings.shape.provider, providerBinaries.optional()]),
      run: (provider: ProviderStatus['provider'], config?: ProviderConfiguration) =>
        providers.statusOf(provider, config),
    },
    'providers.accountEmails': { args: z.tuple([]), run: () => providers.accountEmails() },
    'providers.accountLogins': { args: z.tuple([]), run: () => providers.accountLogins() },
    'providers.signIn': {
      args: z.tuple([agentSettings.shape.provider, agentSettings.shape.accountId, antigravitySignIn.optional()]),
      run: async (provider: ProviderStatus['provider'], accountId?: string, method?: AntigravitySignIn) => {
        if (method && provider !== 'antigravity') throw new Error('This provider has one sign-in method')
        const key = method?.apiKey?.trim()
        const name = method && antigravityKeyName(method.method)
        if (method && name && key) {
          // A key is a credential: it joins Antigravity's variables in the host credential store, like any other.
          assertAdminister(host)
          const current = environment.status(true).values ?? {}
          await environment.save({
            ...current,
            antigravity: [
              ...(current.antigravity ?? []).filter((entry) => entry.key !== name),
              { key: name, value: key },
            ],
          })
        }
        return providers.signIn(provider, accountId, method && { ...method, apiKey: undefined })
      },
    },
    // The code a provider's sign-in page shows; null abandons the sign-in.
    'providers.completeSignIn': {
      args: z.tuple([
        agentSettings.shape.provider,
        z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
        z.string().max(16_384).nullable(),
      ]),
      run: (provider: ProviderStatus['provider'], accountId: string, code: string | null) =>
        providers.completeSignIn(provider, accountId, code),
    },
    // Keys are credentials: only the execution host enters them; other clients see that a login uses one.
    'providers.setApiKey': {
      args: z.tuple([
        agentSettings.shape.provider,
        z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
        z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/),
        z.string().max(MAX_API_KEY_LENGTH).nullable(),
      ]),
      run: (provider: ProviderStatus['provider'], accountId: string, variable: string, key: string | null) => {
        assertAdminister(host)
        return providers.setApiKey(provider, accountId, variable, key, apiKeys)
      },
    },
    'providers.loginCommand': {
      args: z.tuple([
        agentSettings.shape.provider,
        providerBinaries.optional(),
        z.boolean().optional(),
        z.literal('grok-command').optional(),
      ]),
      run: (
        provider: ProviderStatus['provider'],
        config?: ProviderConfiguration,
        remote?: boolean,
        method?: LoginMethod,
      ) => providers.loginCommand(provider, config, remote, method),
    },
    'providers.update': {
      args: z.tuple([agentSettings.shape.provider, z.boolean().optional()]),
      run: (provider: ProviderStatus['provider'], now?: boolean) => providers.update(provider, now),
    },
    'providers.updates': { args: z.tuple([]), run: () => providers.updates() },
    'providers.dismissUpdate': {
      args: z.tuple([agentSettings.shape.provider, relPath, z.string().max(200)]),
      run: (provider: ProviderStatus['provider'], binary: string, latestVersion: string) =>
        providers.dismiss({ provider, binary, latestVersion } as ProviderStatus),
    },
    // Values are credentials: only the execution host reads or changes them; other clients see names.
    'providers.environment': {
      args: z.tuple([z.boolean().optional()]),
      run: async (retry?: boolean) => {
        if (retry) await environment.load()
        return { ...environment.status(host.canAdministerIntegrations?.() === true), ...administerBlockField(host) }
      },
    },
    'providers.setEnvironment': {
      args: z.tuple([environmentValues]),
      run: async (values: ProviderEnvironmentValues) => {
        assertAdminister(host)
        const saved = await environment.save(values)
        // An API key or endpoint typed here changes whose plan the gauges show.
        usageConfigurationChanged()
        return saved
      },
    },
    'providers.pickBinary': { args: z.tuple([]), run: () => host.native('pickExecutable') },
    'usage.get': { args: z.tuple([]), run: () => usage.list() },
    // Only logins that are on and signed in: the others can fetch no fresh usage, so they would show as stale.
    'usage.accounts': {
      args: z.tuple([]),
      run: () => shownPlanReadings(usage.all(), ctx.loadPreferences().providerBinaries, providers.signedOutLogins()),
    },
    'usage.activity': {
      args: z.tuple([z.number().int().min(1).max(31)]),
      run: (days: number) => {
        const start = new Date()
        start.setHours(0, 0, 0, 0)
        start.setDate(start.getDate() - (days - 1))
        return agents.activity(start.getTime())
      },
    },
    'usage.costs': {
      args: z.tuple([z.number().int().min(1).max(MAX_COST_DAYS)]),
      run: async (days: number) => {
        const start = new Date()
        start.setHours(0, 0, 0, 0)
        start.setDate(start.getDate() - (days - 1))
        const since = start.getTime()
        const [rows, valuation] = await Promise.all([agents.readPooled({ kind: 'costRows', since }), valuing()])
        return costReport({ rows, since, days, ...valuation })
      },
    },
    'usage.thread': {
      args: z.tuple([id]),
      run: async (sessionId: string) => {
        const taskId = agents.get(sessionId).taskId
        if (!taskId) return null
        const [rows, valuation] = await Promise.all([agents.readPooled({ kind: 'threadCostRows', taskId }), valuing()])
        return rows.length ? threadCost(costReport({ rows, since: 0, days: 0, ...valuation })) : null
      },
    },
    'usage.rates': { args: z.tuple([]), run: () => exchangeRates.current() },
    'usage.refresh': {
      args: z.tuple([]),
      run: async () => {
        await accountUsage.refresh()
        return usage.list()
      },
    },
    'advisor.claude': { args: z.tuple([]), run: () => ({ model: claudeAdvisorModel() }) },
  }
}
