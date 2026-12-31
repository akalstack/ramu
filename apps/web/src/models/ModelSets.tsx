import { recommendedSets } from '@ramu/shared/providers/modelDefaults'
import type { ModelListState } from '@ramu/shared/providers/hostCatalogs'
import { ASKER_PROVIDERS, ASKER_STAYS } from '@ramu/shared/providers/askers'
import { t } from '../i18n'
import { effortName, providerEnabled, providerName } from '@ramu/shared/providers/providers'
import { BootScreen } from '../Brand'
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  DEFAULT_AGENT_SETTINGS,
  type AgentProvider,
  type AgentSettings,
  type ModelPreferences,
  type ModelStep,
  type ProviderCatalog,
  type ReasoningEffort,
} from '@ramu/shared/types'
import { useAppSettings } from '../settings/AppSettings'
import { useHost, useHostId } from '../workspace/HostProvider'
import {
  hostModelsConnected,
  readHostModels,
  reloadHostModels,
  saveHostModelSets,
  setHostModelSets,
  useHostModels,
  type HostModels,
} from './modelSetsCache'
import { ownHostId } from '../hosts'
import { stableContext } from '../lib/stableContext'

import { modelDisplayName } from '@ramu/shared/providers/modelLabel'
export { modelDisplayName }
export const effortDisplayName = (effort: ReasoningEffort | null, _provider: AgentProvider) =>
  effort ? t(effortName(effort)) : ''
/** The model and effort names Ramu shows for a chat's settings, as the model chip shows them. */
export function settingsNames(settings: AgentSettings, catalogs: ProviderCatalog[]): { model: string; effort: string } {
  const models = catalogs.flatMap((catalog) => catalog.models)
  const entry =
    models.find((item) => item.provider === settings.provider && item.id === settings.model) ??
    (!settings.model ? models.find((item) => item.provider === settings.provider && item.isDefault) : undefined)
  return {
    model: modelDisplayName(entry?.name ?? (settings.model || `${providerName(settings.provider)} default`)),
    effort: effortDisplayName(settings.effort ?? entry?.defaultEffort ?? null, settings.provider),
  }
}

export function modelStepName(step: ModelStep, catalogs: ProviderCatalog[]) {
  const model = catalogs
    .flatMap((catalog) => catalog.models)
    .find((entry) => entry.provider === step.provider && (entry.id === step.model || (!step.model && entry.isDefault)))
  // A step keeps the name it was saved with, its effort included, while its model is not on the list.
  if (!model && step.model && step.name) return step.name
  return `${modelDisplayName(model?.name ?? (step.model || `${providerName(step.provider)} default`))} ${effortDisplayName(step.effort ?? model?.defaultEffort ?? null, step.provider)}`.trim()
}

export { recommendedSets } from '@ramu/shared/providers/modelDefaults'

interface ModelSetsValue {
  /** The host these belong to; null for a value that holds for everything below it (`ModelSetsOverride`). */
  host: string | null
  preferences: ModelPreferences
  catalogs: ProviderCatalog[]
  /** Whether there are models to choose from, and if not, why. */
  state: ModelListState
  /** The host is being asked for its models now. */
  reading: boolean
  error: string | null
  save: (preferences: ModelPreferences) => Promise<void>
  /** Asks every provider again unless `rediscover` is false; the host keeps its list current after a settings change. */
  reload: (options?: { rediscover?: boolean }) => Promise<void>
  initialSettings: AgentSettings
  /** Why only these are offered here, where that is not all the host has. */
  why?: string
}

const Context = stableContext<ModelSetsValue | null>('ModelSets', null)

/** The settings a new thread starts with, read when called. The object lasts as long as the window. */
const InitialSettings = stableContext<{ current: AgentSettings } | null>('InitialSettings', null)

/** A host's sets before it was read: no other host's stand in for them. */
const UNREAD_SETS = recommendedSets([])

function modelSetsValue(host: string, models: HostModels, defaults: AgentSettings): ModelSetsValue {
  const preferences = models.preferences ?? UNREAD_SETS
  const selected =
    preferences.sets
      .find((set) => set.id === preferences.defaultSetId)
      ?.steps.find((step) => step.id === preferences.defaultStepId) ?? preferences.sets[0]!.steps[0]!
  // A model chosen directly wins over the default step.
  const start = preferences.defaultModel ?? selected
  return {
    host,
    preferences,
    catalogs: models.catalogs,
    state: models.state,
    reading: models.reading,
    error: models.error,
    initialSettings: {
      ...DEFAULT_AGENT_SETTINGS,
      access: defaults.access,
      autoFallback: defaults.autoFallback,
      provider: start.provider,
      model: start.model,
      effort: start.effort,
      ...(start.accountId ? { accountId: start.accountId } : {}),
    },
    save: (value) => saveHostModelSets(host, value),
    reload: ({ rediscover = true } = {}) => reloadHostModels(host, rediscover),
  }
}

export function ModelSetsProvider({ children }: { children: ReactNode }) {
  const { id: hostId } = useHost()
  const app = useAppSettings()
  const models = useHostModels(hostId)
  const { providerBinaries, defaultAccess, defaultAutoFallback } = app.preferences
  const providerSelection = JSON.stringify(providerBinaries)
  const readFor = useRef<string | null>(null)
  useEffect(() => {
    // The last answer shows at once while a fresh one loads. Another provider setup on the same host needs a new read.
    if (readFor.current === hostId) void reloadHostModels(hostId, false).catch(() => {})
    else void readHostModels(hostId)
    readFor.current = hostId
  }, [providerSelection, hostId])
  useEffect(() => {
    const on = globalThis.window?.ramu?.on
    const offs = [
      on?.('settings:models', (value, from) => setHostModelSets(from ?? ownHostId(), value)),
      on?.('background:connection', ({ connected }, from) => {
        if (connected) hostModelsConnected(from ?? ownHostId())
      }),
    ]
    return () => offs.forEach((off) => off?.())
  }, [])
  // A provider just turned off leaves at once, also when the host can name none any more.
  const offered = useMemo(
    () => ({
      ...models,
      catalogs: models.catalogs.filter((catalog) => providerEnabled(providerBinaries, catalog.provider)),
    }),
    [models, providerBinaries],
  )
  const value = modelSetsValue(hostId, offered, {
    ...DEFAULT_AGENT_SETTINGS,
    access: defaultAccess,
    autoFallback: defaultAutoFallback,
  })
  const latestInitial = useRef<AgentSettings>(DEFAULT_AGENT_SETTINGS)
  latestInitial.current = value.initialSettings
  // Only the window's first host is waited for: the shell stays mounted when another one is chosen.
  const [started, setStarted] = useState(false)
  if (!started && models.preferences) setStarted(true)
  if (!started && !models.preferences) return <BootScreen />
  return (
    <Context.Provider value={value}>
      <InitialSettings.Provider value={latestInitial}>{children}</InitialSettings.Provider>
    </Context.Provider>
  )
}
/** `useModelSets().initialSettings` for a handler: every thread row has one, and none is drawn again as models change. */
export function useInitialSettingsReader(): () => AgentSettings {
  const latest = useContext(InitialSettings)
  if (!latest) throw new Error('ModelSetsProvider missing')
  return () => latest.current
}
/**
 * The models, sets and starting settings of the host this part of the window shows, which can be another than the one on
 * screen: a thread open beside its chat, or a routine being edited, chooses from its own host's models.
 */
export function useModelSets(): ModelSetsValue {
  const value = useContext(Context)
  if (!value) throw new Error('ModelSetsProvider missing')
  const host = useHostId()
  const away = value.host !== null && value.host !== host
  const models = useHostModels(away ? host : null)
  const own = useMemo(
    () => (away ? modelSetsValue(host, models, value.initialSettings) : null),
    [away, host, models, value.initialSettings],
  )
  return own ?? value
}

/**
 * For a thread that answers someone who may only ask (`asks`): offers everything below it only the providers that can
 * hold it to that, and the picker says why.
 */
export function AskerModels({ asks, children }: { asks: boolean; children: ReactNode }) {
  const value = useModelSets()
  const only = useMemo((): ModelSetsValue | null => {
    if (!asks) return null
    const sets = value.preferences.sets.flatMap((set) => {
      const steps = set.steps.filter((step) => ASKER_PROVIDERS.has(step.provider))
      return steps.length ? [{ ...set, steps }] : []
    })
    return {
      ...value,
      why: ASKER_STAYS,
      preferences: { ...value.preferences, sets },
      catalogs: value.catalogs.filter((catalog) => ASKER_PROVIDERS.has(catalog.provider)),
    }
  }, [asks, value])
  return <Context.Provider value={only ?? value}>{children}</Context.Provider>
}

/** Shows other sets or models to everything below it, whichever host it is on. */
export function ModelSetsOverride({ value, children }: { value: Omit<ModelSetsValue, 'host'>; children: ReactNode }) {
  return <Context.Provider value={{ ...value, host: null }}>{children}</Context.Provider>
}
