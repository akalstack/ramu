import { z } from 'zod'
import {
  portableSettings,
  sameValue,
  schemaKey,
  type SettingEdit,
  type SettingsSnapshot,
  type SettingSchema,
} from '@ramu/shared/settingsCompatibility'
import type { AppPreferences, ModelPreferences, ProviderCatalog } from '@ramu/shared/types'
import { MODEL_FLOW_FIELD, applyLayerEdit } from '@ramu/shared/modelFlow'
import type { SharedMobileField } from '@ramu/shared/sharedFields'
import { parseLayer, type PreferenceLayer } from '@ramu/shared/preferenceScopes'
import { migrateModelDefaults, recommendedSets } from '@ramu/shared/providers/modelDefaults'
import { applySettingEdits, validateSettingModels } from '../../sharedSettings'
import { retiredSetting } from '@ramu/shared/settingsCatalog'
import { appPreferences, appPreferencesSchema, modelPreferences } from '../preferences'
import { UI_TELEMETRY_FEATURES, type TelemetryDevice, type UiTelemetryFeature } from '@ramu/shared/telemetry'
import type { RegisterHandlers } from '../types'
import { FirstRun } from '../../firstRun'
import { FIRST_RUN_STEPS, type FirstRunStep } from '@ramu/shared/firstRun'

/** App preferences (including the portable settings snapshot and patching) and model sets. */
export const registerSettingsHandlers: RegisterHandlers = ({
  host,
  workspace,
  agents,
  providers,
  loadPreferences,
  savePreferences,
  diagnostics,
  telemetry,
  settingsChanges,
}) => {
  const firstRun = new FirstRun({
    getAppState: (key, fallback) => workspace.getAppState(key, fallback),
    setAppState: (key, value) => workspace.setAppState(key, value),
    providerStatus: () => providers.status(),
    projectCount: () => workspace.listProjects().length,
    threadCount: () => workspace.listTaskBasics().length,
    allowed: process.env.RAMU_FAKE_AGENT !== '1' || process.env.RAMU_E2E_ONBOARDING === '1',
  })
  const modelSettingsSchema = z.toJSONSchema(modelPreferences.nullable(), { unrepresentable: 'any' }) as SettingSchema
  const selectionMode = z.enum(['model', 'effort'])
  const selectionModeSchema = z.toJSONSchema(selectionMode) as SettingSchema
  // The all-mobile layer: `inherit` removes it so phones follow the all-device value again.
  const mobileMode = z.enum(['inherit', 'model', 'effort'])
  const mobileModeSchema = z.toJSONSchema(mobileMode) as SettingSchema
  const modelSettings = () => workspace.getAppState<ModelPreferences | null>('model-preferences', null)
  const settingsSnapshot = async (known?: ProviderCatalog[]): Promise<SettingsSnapshot> => {
    const preferences = loadPreferences(),
      models = modelSettings()
    return {
      protocol: 1,
      preferences,
      models,
      catalogs: known ?? (agents ? await agents.catalog() : []),
      settings: [
        ...portableSettings(appPreferencesSchema, preferences as unknown as Record<string, unknown>),
        { path: '$models', schema: modelSettingsSchema, value: models, agentMayChange: true },
        {
          path: '$models.defaultBarMode',
          schema: selectionModeSchema,
          value: models?.defaultBarMode ?? 'model',
          agentMayChange: true,
        },
        {
          path: '$models.mobileBarMode',
          schema: mobileModeSchema,
          value: models?.mobileBarMode ?? 'inherit',
          agentMayChange: true,
        },
      ],
      ...(settingsChanges ? { agentMarks: settingsChanges.marks() } : {}),
    }
  }

  const changeCards = () => {
    if (!settingsChanges) throw new Error('Settings cards are unavailable on this host.')
    return settingsChanges
  }

  // The mobile layer of shared display preferences lives on the host the phones are paired with; the host's own
  // setting is the all-device baseline and each phone keeps its device layer locally.
  const mobileLayer = () => parseLayer(workspace.getAppState<PreferenceLayer | null>('preference-layer-mobile', null))
  const layerSnapshot = () => ({ protocol: 1 as const, mobile: mobileLayer() })

  return {
    'preferences.layers.get': { args: z.tuple([]), run: layerSnapshot },
    'preferences.layers.set': {
      args: z.tuple([
        // Each shared field accepts only its own values; `value` absent clears the override.
        z.discriminatedUnion('id', [
          z.object({
            id: z.literal(MODEL_FLOW_FIELD),
            value: selectionMode.optional(),
            at: z.number().finite(),
            by: z.string().min(1).max(80),
          }),
          z.object({
            id: z.literal('queueWhileBusy'),
            value: z.enum(['steer', 'queue']).optional(),
            at: z.number().finite(),
            by: z.string().min(1).max(80),
          }),
        ]),
      ]),
      run: (edit: { id: SharedMobileField; value?: string | boolean; at: number; by: string }) => {
        const { layer, applied } = applyLayerEdit(mobileLayer(), edit.id, {
          ...(edit.value !== undefined ? { value: edit.value } : {}),
          at: Math.min(edit.at, Date.now() + 5 * 60_000),
          by: edit.by,
        })
        if (applied) {
          workspace.setAppState('preference-layer-mobile', layer)
          host.send('settings:changed', loadPreferences())
        }
        return { ...layerSnapshot(), applied }
      },
    },
    'settings.permissions.clear': {
      args: z.tuple([
        z
          .object({ scope: z.enum(['user', 'project', 'projects', 'all']), projectId: z.string().optional() })
          .optional(),
      ]),
      run: (removal) => agents.clearPermissionApprovals(removal),
    },
    'settings.permissions.list': { args: z.tuple([]), run: () => agents.listPermissionApprovals() },
    'settings.permissions.remove': {
      args: z.tuple([z.string().max(2000)]),
      run: (id) => agents.removePermissionApproval(id),
    },
    // Kept for released apps; the first-run record answers them.
    'onboarding.get': { args: z.tuple([]), run: async () => ({ needed: (await firstRun.view()).needed }) },
    'onboarding.complete': { args: z.tuple([]), run: async () => void (await firstRun.finish()) },
    'firstRun.get': { args: z.tuple([]), run: () => firstRun.view() },
    'firstRun.mark': {
      args: z.tuple([z.enum(FIRST_RUN_STEPS), z.boolean().optional()]),
      run: (step: FirstRunStep, skipped?: boolean) => firstRun.mark(step, skipped),
    },
    'firstRun.finish': { args: z.tuple([]), run: () => firstRun.finish() },
    'diagnostics.export': { args: z.tuple([]), run: () => diagnostics?.export() ?? '{}' },
    'diagnostics.clear': { args: z.tuple([]), run: () => diagnostics?.clear() },
    'diagnostics.nativeEvent': {
      args: z.tuple([z.enum(['renderer-crash', 'desktop-crash'])]),
      run: (kind: 'renderer-crash' | 'desktop-crash') => diagnostics?.record(kind),
    },
    'telemetry.status': {
      args: z.tuple([]),
      run: () => telemetry?.status() ?? { available: false, enabled: false, lastSentAt: null },
    },
    'telemetry.preview': { args: z.tuple([]), run: () => telemetry?.preview() ?? '{}' },
    'telemetry.count': {
      args: z.tuple([z.enum(UI_TELEMETRY_FEATURES)]),
      run: (feature: UiTelemetryFeature) => telemetry?.count(feature),
    },
    'telemetry.device': {
      args: z.tuple([
        z.object({
          appearance: z.enum(['system', 'light', 'dark']),
          theme: z.enum(['built_in', 'custom']),
          hosts: z.number().int().min(0).max(1000),
        }),
      ]),
      run: (device: TelemetryDevice) => telemetry?.device(device),
    },
    'settings.app.get': { args: z.tuple([]), run: loadPreferences },
    'settings.app.snapshot': { args: z.tuple([]), run: () => settingsSnapshot() },
    'settings.app.patch': {
      args: z.tuple([
        z
          .array(
            z.object({
              path: z.string().min(1).max(200),
              schema: z.record(z.string(), z.unknown()),
              before: z.unknown().optional(),
              value: z.unknown().optional(),
            }),
          )
          .min(1)
          .max(200),
      ]),
      run: async (sent: SettingEdit[]) => {
        // Released apps may still send a retired setting; it is accepted and ignored.
        // v1.1.0-rc.4 apps name a changed setting twice; an identical copy is one change.
        const named = new Map<string, SettingEdit>()
        for (const edit of sent) {
          if (retiredSetting(edit.path)) continue
          const earlier = named.get(edit.path)
          if (earlier && !sameValue(earlier, edit))
            throw new Error(`Setting named twice: ${edit.path}. Reload before saving.`)
          named.set(edit.path, edit)
        }
        const edits = [...named.values()]
        if (!edits.length) return settingsSnapshot()
        // Resolve dynamic choices before reading current values; comparison and persistence then stay synchronous.
        const catalogs = agents ? await agents.catalog() : null
        const MODEL_PATHS = ['$models', '$models.defaultBarMode', '$models.mobileBarMode']
        const modelEdits = edits.filter((edit) => MODEL_PATHS.includes(edit.path))
        const modelEdit = modelEdits.find((edit) => edit.path === '$models')
        const modeEdit = modelEdits.find((edit) => edit.path === '$models.defaultBarMode')
        const mobileEdit = modelEdits.find((edit) => edit.path === '$models.mobileBarMode')
        if (modelEdit && schemaKey(modelEdit.schema) !== schemaKey(modelSettingsSchema))
          throw new Error('Model options changed. Reload before saving.')
        if (modelEdit && !sameValue(modelSettings(), modelEdit.before) && !sameValue(modelSettings(), modelEdit.value))
          throw new Error('Model sets changed elsewhere. Reload before saving.')
        if (modeEdit && schemaKey(modeEdit.schema) !== schemaKey(selectionModeSchema))
          throw new Error('Model selection options changed. Reload before saving.')
        const currentMode = modelSettings()?.defaultBarMode ?? 'model'
        if (modeEdit && !sameValue(currentMode, modeEdit.before) && !sameValue(currentMode, modeEdit.value))
          throw new Error('Model selection changed elsewhere. Reload before saving.')
        if (mobileEdit && schemaKey(mobileEdit.schema) !== schemaKey(mobileModeSchema))
          throw new Error('Model selection options changed. Reload before saving.')
        const currentMobile = modelSettings()?.mobileBarMode ?? 'inherit'
        if (mobileEdit && !sameValue(currentMobile, mobileEdit.before) && !sameValue(currentMobile, mobileEdit.value))
          throw new Error('Model selection changed elsewhere. Reload before saving.')
        // Held changes can bring the model sets and a picker style together; the style applies on top of the sets.
        const models = modelEdits.length
          ? modelPreferences.parse({
              ...(modelEdit
                ? modelPreferences.parse(modelEdit.value)
                : (modelSettings() ?? recommendedSets(catalogs ?? []))),
              ...(modeEdit ? { defaultBarMode: selectionMode.parse(modeEdit.value) } : {}),
              ...(mobileEdit
                ? {
                    mobileBarMode: ((value) => (value === 'inherit' ? undefined : value))(
                      mobileMode.parse(mobileEdit.value),
                    ),
                  }
                : {}),
            })
          : undefined
        const stored = loadPreferences()
        let preferences: AppPreferences
        try {
          preferences = applySettingEdits(
            appPreferencesSchema,
            appPreferences,
            { ...stored, agentBrowser: stored.agentBrowser ?? appPreferences.shape.agentBrowser.parse(undefined) },
            edits.filter((edit) => !MODEL_PATHS.includes(edit.path)),
          )
        } catch (error) {
          // The person reads a short sentence; the full validation detail stays in the host log.
          console.error('Could not save settings:', error)
          throw error
        }
        for (const edit of edits) {
          const match =
            /^providerBinaries\.([^.]+)\.(accountId|accounts|accountOrder|defaultAccountEnabled|defaultAccountRemoved|defaultAccountName)$/.exec(
              edit.path,
            )
          if (!match) continue
          const config = (
            preferences.providerBinaries as Record<
              string,
              {
                accountId?: string
                accounts?: { id: string; enabled?: boolean }[]
                defaultAccountEnabled?: boolean
              }
            >
          )[match[1]!]
          if (
            config &&
            config.defaultAccountEnabled === false &&
            !config.accounts?.some((account) => account.enabled !== false)
          )
            throw new Error('Keep at least one login turned on.')
          if (
            config?.accountId &&
            config.accountId !== 'default' &&
            !config.accounts?.some((account) => account.id === config.accountId && account.enabled !== false)
          )
            throw new Error('Provider account options changed. Reload before saving.')
        }
        if (catalogs) validateSettingModels(edits, catalogs)
        savePreferences(preferences, models)
        // A save is the person's own choice; an agent's card marks its rows again after its save returns.
        settingsChanges?.personChanged(edits.map((edit) => edit.path))
        // Answer with the list already read: a provider change must not hold the save behind a new discovery.
        return settingsSnapshot(catalogs ?? undefined)
      },
    },
    'settings.changeCard.get': {
      args: z.tuple([z.string().min(1).max(100)]),
      run: (cardId: string) => settingsChanges?.get(cardId) ?? null,
    },
    'settings.changeCard.apply': {
      args: z.tuple([z.string().min(1).max(100)]),
      run: (cardId: string) => changeCards().apply(cardId),
    },
    'settings.changeCard.undo': {
      args: z.tuple([z.string().min(1).max(100)]),
      run: (cardId: string) => changeCards().undo(cardId),
    },
    'settings.changeCard.dismiss': {
      args: z.tuple([z.string().min(1).max(100)]),
      run: (cardId: string) => changeCards().dismiss(cardId),
    },
    'settings.app.set': {
      args: z.tuple([appPreferences]),
      run: (preferences: AppPreferences) => savePreferences(preferences),
    },
    'settings.models.get': {
      args: z.tuple([]),
      run: async (): Promise<ModelPreferences> => {
        const catalogs = agents ? await agents.catalog() : []
        const saved = workspace.getAppState<ModelPreferences | null>('model-preferences', null)
        const defaults = recommendedSets(catalogs)
        if (!saved) return defaults
        const updated = migrateModelDefaults(saved, defaults, catalogs)
        if (updated !== saved) {
          workspace.setAppState('model-preferences', updated)
          host.send('settings:models', updated)
        }
        return updated
      },
    },
    'settings.models.set': {
      args: z.tuple([modelPreferences]),
      run: (preferences: ModelPreferences) => {
        workspace.setAppState('model-preferences', preferences)
        host.send('settings:models', preferences)
      },
    },
  }
}
