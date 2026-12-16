import type { AppPreferences, ModelPreferences, ProviderCatalog } from './types'
/** A server advertises its actual setting constraints, independently of its app version. */
export interface SettingSchema {
  type?: string
  enum?: unknown[]
  const?: unknown
  properties?: Record<string, SettingSchema>
  items?: SettingSchema
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  minItems?: number
  maxItems?: number
  pattern?: string
  [key: string]: unknown
}
export interface SharedSetting {
  path: string
  schema: SettingSchema
  value: unknown
  /** False for a setting only the person may change (`PERSON_ONLY` in its schema or a group's above it). */
  agentMayChange: boolean
}
/** Where an agent's change to a setting came from, shown on its row until the person changes it again. */
export interface AgentSettingMark {
  path: string
  taskId: string
  /** The thread's name when the change was made; the row links to the thread itself. */
  thread: string
  at: number
}
export interface SettingsSnapshot {
  protocol: 1
  settings: SharedSetting[]
  preferences?: AppPreferences
  models?: ModelPreferences | null
  catalogs?: ProviderCatalog[]
  /** Settings an agent changed that the person has not changed since. */
  agentMarks?: AgentSettingMark[]
}
export interface SettingEdit {
  path: string
  schema: SettingSchema
  before: unknown
  value: unknown
}

/**
 * Schema keyword marking a setting, or a group of them, that agents can never change: anything that widens what agents
 * may do or who can reach the host. Agents still find these rows and point the person to them.
 */
export const PERSON_ONLY = 'personOnly'

/** Ignore presentation/default annotations; preserve every validation constraint. */
export function schemaKey(value: unknown): string {
  const normalize = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(normalize)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .filter(([key]) => !['default', 'description', 'title', '$schema', PERSON_ONLY].includes(key))
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, entry]) => [key, normalize(entry)]),
          )
        : value
  return JSON.stringify(normalize(value))
}
export const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** A linked host's settings as Settings compares them with the host it edits. */
export interface LinkedSettings {
  id: string
  name: string
  snapshot: SettingsSnapshot
}
/**
 * The linked hosts where a setting has a value other than `value`, in their order. A host that does not know the setting
 * is left out: it cannot take the value, so it is not "different".
 */
export function hostsWhereDifferent<Host extends LinkedSettings>(
  path: string,
  value: unknown,
  others: readonly Host[],
): Host[] {
  return others.filter((host) => {
    const there = host.snapshot.settings.find((field) => field.path === path)
    return !!there && !sameValue(there.value, value)
  })
}

/** Advertise every editable setting, including structured lists and optional provider configuration. */
export function portableSettings(
  schema: SettingSchema,
  preferences: Record<string, unknown>,
  prefix = '',
  personOnly = schema[PERSON_ONLY] === true,
): SharedSetting[] {
  return Object.entries(schema.properties ?? {}).flatMap(([key, field]): SharedSetting[] => {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) return []
    const path = prefix ? `${prefix}.${key}` : key
    const value = preferences[key]
    const protectedField = personOnly || field[PERSON_ONLY] === true
    if (field.type === 'object' && field.properties)
      return portableSettings(field, (value ?? {}) as Record<string, unknown>, path, protectedField)
    if (
      field.type === 'object' &&
      field.additionalProperties &&
      typeof field.additionalProperties === 'object' &&
      (field.propertyNames as SettingSchema | undefined)?.enum
    ) {
      const keys = (field.propertyNames as SettingSchema).enum!.filter(
        (entry): entry is string => typeof entry === 'string',
      )
      return portableSettings(
        { properties: Object.fromEntries(keys.map((key) => [key, field.additionalProperties as SettingSchema])) },
        (value ?? {}) as Record<string, unknown>,
        path,
        protectedField,
      )
    }
    if (field.const !== undefined) return []
    return [{ path, schema: field, value, agentMayChange: !protectedField }]
  })
}

/** Whether a host's fallback order stores the login a row names. */
export const rowsNameLogins = (schema: SettingSchema | undefined): boolean => !!schema?.items?.properties?.accountId

function withoutRowLogins(schema: SettingSchema): SettingSchema {
  if (!schema.items?.properties) return schema
  const { accountId: _account, ...properties } = schema.items.properties
  return { ...schema, items: { ...schema.items, properties } }
}

/** Different option lists are compatible only for choices every target accepts. */
export function commonSettings(snapshots: SettingsSnapshot[]): SharedSetting[] {
  if (!snapshots.length) return []
  return snapshots[0]!.settings.flatMap((first) => {
    const fields = snapshots.map((snapshot) => snapshot.settings.find((field) => field.path === first.path))
    if (fields.some((field) => !field || field.schema.type !== first.schema.type)) return []
    let schemas = fields.map((field) => field!.schema)
    // A host from before fallback rows named a login stores them without one, so beside it no host is offered the choice.
    if (first.path === 'fallback.order' && schemas.some((schema) => !rowsNameLogins(schema)))
      schemas = schemas.map(withoutRowLogins)
    const ranges = [
      ['minimum', 'maximum'],
      ['minLength', 'maxLength'],
      ['minItems', 'maxItems'],
    ] as const
    const stripOptions = (schema: SettingSchema) =>
      Object.fromEntries(
        Object.entries(schema).filter(
          ([key]) => key !== 'enum' && !ranges.some(([lower, upper]) => key === lower || key === upper),
        ),
      )
    if (schemas.some((schema) => schemaKey(stripOptions(schema)) !== schemaKey(stripOptions(schemas[0]!)))) return []
    const shared = { ...schemas[0]! }
    for (const [lower, upper] of ranges) {
      const minimum = Math.max(
        ...schemas.map((schema) => (typeof schema[lower] === 'number' ? (schema[lower] as number) : -Infinity)),
      )
      const maximum = Math.min(
        ...schemas.map((schema) => (typeof schema[upper] === 'number' ? (schema[upper] as number) : Infinity)),
      )
      if (minimum > maximum) return []
      if (Number.isFinite(minimum)) shared[lower] = minimum
      if (Number.isFinite(maximum)) shared[upper] = maximum
    }
    if (schemas.some((schema) => schema.enum)) {
      const options = schemas
        .find((schema) => schema.enum)!
        .enum!.filter((value) =>
          schemas.every((schema) => !schema.enum || schema.enum.some((option) => sameValue(option, value))),
        )
      return options.length ? [{ ...first, schema: { ...shared, enum: options } }] : []
    }
    return [{ ...first, schema: shared }]
  })
}

/**
 * Whether a setting holds something other than the default its host advertises. A setting whose schema names no
 * default, or that is unset and so follows the default, never differs from it.
 */
export function differsFromDefault(setting: { schema?: SettingSchema } | undefined, value: unknown): boolean {
  const fallback = setting?.schema?.default
  return fallback !== undefined && value !== undefined && !sameValue(value, fallback)
}

/** The edits that put each of `paths` that differs from its advertised default back to that default. */
export function defaultEdits(
  settings: readonly SharedSetting[],
  paths: readonly string[],
  read: (path: string) => unknown,
): [path: string, value: unknown][] {
  const edits: [path: string, value: unknown][] = []
  for (const path of paths) {
    const setting = settings.find((entry) => entry.path === path)
    if (differsFromDefault(setting, read(path))) edits.push([path, structuredClone(setting!.schema.default)])
  }
  return edits
}

export function settingValue(preferences: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (value, key) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined),
      preferences,
    )
}
export function setSettingValue(preferences: Record<string, unknown>, path: string, value: unknown) {
  const keys = path.split('.')
  let parent = preferences
  for (const key of keys.slice(0, -1)) {
    if (!parent[key] || typeof parent[key] !== 'object') parent[key] = {}
    parent = parent[key] as Record<string, unknown>
  }
  if (value === undefined) delete parent[keys.at(-1)!]
  else parent[keys.at(-1)!] = value
}

export function intersectCatalogs(catalogs: ProviderCatalog[][]): ProviderCatalog[] {
  if (!catalogs.length) return []
  return catalogs[0]!.map((catalog) => ({
    ...catalog,
    models: catalog.models.flatMap((model) => {
      const matches = catalogs.map((list) =>
        list
          .flatMap((entry) => entry.models)
          .find((entry) => entry.provider === model.provider && entry.id === model.id),
      )
      if (matches.some((entry) => !entry)) return []
      return [
        {
          ...model,
          efforts: model.efforts.filter((effort) => matches.every((entry) => entry!.efforts.includes(effort))),
        },
      ]
    }),
  }))
}
