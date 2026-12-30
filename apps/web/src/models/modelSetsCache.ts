import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { HostCatalogReader, hasModels, keepKnownCatalogs, type HostCatalogs } from '@ramu/shared/providers/hostCatalogs'
import { migrateModelDefaults, recommendedSets } from '@ramu/shared/providers/modelDefaults'
import { sameValue } from '@ramu/shared/settingsCompatibility'
import type { ModelPreferences, ProviderCatalog } from '@ramu/shared/types'
import { t } from '../i18n'
import { invokerFor } from '../ipc'
import { errorText } from '../lib/errors'

/** A host's models and model sets as this window last read them. */
export interface HostModels extends HostCatalogs {
  /** Null until the host was asked once. */
  preferences: ModelPreferences | null
  /** Whether `preferences` are what the host saved, rather than a stand-in for sets that could not be read. */
  setsKnown: boolean
  error: string | null
}

interface Sets extends Pick<HostModels, 'preferences' | 'setsKnown' | 'error'> {
  /** Counts what was saved or pushed, so a read that began before it does not put the old sets back. */
  edits: number
}

const NO_SETS: Sets = { preferences: null, setsKnown: false, error: null, edits: 0 }
const sets = new Map<string, Sets>()
const shown = new Map<string, HostModels>()
const watched = new Map<string, number>()
const listeners = new Set<() => void>()

const setsOf = (host: string): Sets => sets.get(host) ?? NO_SETS
const publish = (host: string) => {
  const { preferences, setsKnown, error } = setsOf(host)
  shown.set(host, { ...reader.get(host), preferences, setsKnown, error })
  for (const listener of listeners) listener()
}
const setSets = (host: string, change: Partial<Sets>) => {
  sets.set(host, { ...setsOf(host), ...change })
  publish(host)
}

const reader: HostCatalogReader = new HostCatalogReader({
  read: async (host, refresh) => {
    const invoke = invokerFor(host)
    const { edits } = setsOf(host)
    const catalog = refresh ? invoke('agent.catalog', true) : invoke('agent.catalog')
    // The sets follow the models, so a host asked for new ones answers with its sets after it has them.
    if (refresh) await catalog.catch(() => {})
    const [saved, available] = await Promise.allSettled([invoke('settings.models.get'), catalog])
    settleSets(host, edits, saved, available.status === 'fulfilled' ? available.value : [])
    if (available.status === 'rejected') throw available.reason
    return available.value
  },
  changed: publish,
  wanted: (host) => watched.has(host),
})

function settleSets(
  host: string,
  edits: number,
  saved: PromiseSettledResult<ModelPreferences | null>,
  answer: ProviderCatalog[],
) {
  const held = setsOf(host)
  if (edits !== held.edits) return
  const defaults = recommendedSets(keepKnownCatalogs(reader.get(host).catalogs, answer))
  if (saved.status === 'rejected') {
    setSets(host, {
      preferences: held.setsKnown ? held.preferences : defaults,
      error: t('Could not load saved model sets: {0}', { 0: errorText(saved.reason) }),
    })
    return
  }
  const value = saved.value ?? defaults
  // Only a host that listed its models says what its default set should hold.
  const updated = hasModels(answer) ? migrateModelDefaults(value, defaults, answer) : value
  setSets(host, { preferences: updated, setsKnown: true, error: null })
  if (saved.value && updated !== value)
    void saveDefaults(host, edits, value, updated).catch((reason: unknown) => {
      if (setsOf(host).edits === edits)
        setSets(host, { error: t('Could not save updated defaults: {0}', { 0: errorText(reason) }) })
    })
}

async function saveDefaults(host: string, edits: number, before: ModelPreferences, value: ModelPreferences) {
  const invoke = invokerFor(host)
  const snapshot = await invoke('settings.app.snapshot')
  if (setsOf(host).edits !== edits) return
  const field = snapshot.settings.find((field) => field.path === '$models')
  if (!field) throw new Error(t('Update the host to save model defaults safely.'))
  await invoke('settings.app.patch', [{ path: field.path, schema: field.schema, before, value }])
}

const UNREAD: HostModels = {
  catalogs: [],
  state: 'loading',
  reading: false,
  preferences: null,
  setsKnown: false,
  error: null,
}
export const hostModels = (host: string): HostModels => shown.get(host) ?? UNREAD

/** Reads a host's models and sets, or joins the read under way. What it could not read stays as it was. */
export const readHostModels = (host: string): Promise<void> => reader.read(host)

/** Reads them after a change; `rediscover` has the host ask every provider again. Rejects when the list cannot be read. */
export const reloadHostModels = (host: string, rediscover: boolean): Promise<void> => reader.reload(host, rediscover)

/** Follows a host that connected again, whose list may have been missed or have changed meanwhile. */
export const hostModelsConnected = (host: string): void => reader.connected(host)

/** The sets a host holds now, from a save made here or a change it sent. */
export function setHostModelSets(host: string, preferences: ModelPreferences): void {
  setSets(host, { preferences, setsKnown: true, error: null, edits: setsOf(host).edits + 1 })
}

/** Saves a host's model sets over the ones this window shows. */
export async function saveHostModelSets(host: string, value: ModelPreferences): Promise<void> {
  const { preferences, setsKnown, edits } = setsOf(host)
  // A stand-in must never replace the sets the host holds.
  if (!preferences || !setsKnown)
    throw new Error(t('This host’s saved models have not been read yet. Try again in a moment.'))
  const invoke = invokerFor(host)
  const snapshot = await invoke('settings.app.snapshot')
  const modeOnly = sameValue({ ...value, defaultBarMode: undefined }, { ...preferences, defaultBarMode: undefined })
  const modeField = modeOnly ? snapshot.settings.find((field) => field.path === '$models.defaultBarMode') : undefined
  const field = modeField ?? snapshot.settings.find((field) => field.path === '$models')
  if (!field) throw new Error(t('Update the host to save model preferences safely.'))
  const saved = await invoke('settings.app.patch', [
    {
      path: field.path,
      schema: field.schema,
      before: modeField ? (preferences.defaultBarMode ?? 'model') : snapshot.models === null ? null : preferences,
      value: modeField ? (value.defaultBarMode ?? 'model') : value,
    },
  ])
  const now = setsOf(host)
  if (saved.models && (now.edits === edits || sameValue(now.preferences, saved.models)))
    setHostModelSets(host, saved.models)
}

/** Reads a host's models ahead of the shell that needs them, so putting that host on screen does not wait for them. */
export const warmModelSets = (host: string): Promise<void> => reader.ask(host)

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

const watch = (host: string) => {
  watched.set(host, (watched.get(host) ?? 0) + 1)
  void reader.ask(host)
  return () => {
    const left = (watched.get(host) ?? 1) - 1
    if (left) watched.set(host, left)
    else watched.delete(host)
  }
}

/** A host's models, kept current while something shows them. Null follows no host. */
export function useHostModels(host: string | null): HostModels {
  const models = useSyncExternalStore(subscribe, () => (host === null ? UNREAD : hostModels(host)))
  useEffect(() => (host === null ? undefined : watch(host)), [host])
  return models
}

/** The models of several hosts by host id, for a screen that lists threads of many. `hosts` is joined by newlines. */
export function useModelsByHost(hosts: string): ReadonlyMap<string, HostModels> {
  const ids = useMemo(() => (hosts ? hosts.split('\n') : []), [hosts])
  const held = useRef<ReadonlyMap<string, HostModels>>(new Map())
  useEffect(() => {
    const offs = ids.map(watch)
    return () => offs.forEach((off) => off())
  }, [ids])
  return useSyncExternalStore(subscribe, () => {
    // The same map while none of them changed, so what is worked out from it is kept.
    if (held.current.size !== ids.length || ids.some((id) => held.current.get(id) !== hostModels(id)))
      held.current = new Map(ids.map((id) => [id, hostModels(id)]))
    return held.current
  })
}
