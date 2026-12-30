import { SettingsFieldContext } from './settingsField'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { AppPreferences, ModelPreferences } from '@ramu/shared/types'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import {
  commonSettings,
  intersectCatalogs,
  sameValue,
  setSettingValue,
  settingValue,
  type SettingEdit,
  type SettingSchema,
  type SettingsSnapshot,
} from '@ramu/shared/settingsCompatibility'
import {
  SECTION_SCOPES,
  patchSettingEdits,
  planSettingWrites,
  settingScope,
  settingSpread,
  settingsSaveError,
  writeStatus,
  writeOutcome,
  type QueuedSettingWrite,
  type ScopeHost,
  type SettingScope,
  type SettingWriteOutcome,
} from '@ramu/shared/settingScopes'
import { settingsSectionOf } from '@ramu/shared/settingsMenu'
import {
  applyHeldSettings,
  discardHeldSettings,
  heldSettings,
  heldSettingsKey,
  holdSettingWrites,
  subscribeHeldSettings,
} from './settingsQueue'
import { lastKnownHostSettings, rememberHostSettings } from './settingsLastKnown'
import { HeldMark } from './HeldMark'
import { SettingHosts } from './SettingHosts'
import { ChangeMark } from './ChangeMark'
import { recommendedSets } from '@ramu/shared/providers/modelDefaults'
import { invoke, invokeOn, ramu, invokerFor } from '../ipc'
import { isViewOnly, VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { mayUse } from '@ramu/shared/devicePermissions'
import { useComputers } from '../workspace/computers'
import { eventsOf } from '../workspace/hostChanges'
import { isHostPushChannel } from '@ramu/shared/pushChannels'
import { errorText } from '../lib/errors'
import { useHostId } from '../workspace/HostProvider'
import { ownHostId } from '../hosts'
import { t } from '../i18n'

export type SettingsScope = ReturnType<typeof useSettingsScope>
export const SettingsScopeContext = createContext<SettingsScope | null>(null)
/** A host's refusal as the page shows it: a raw validation dump becomes a short sentence naming the host. */
const failedSettingText = (host: string, reason: unknown) =>
  settingsSaveError(host, errorText(reason), t) ?? errorText(reason)
const currentValue = (snapshot: SettingsSnapshot, path: string) =>
  snapshot.settings.find((field) => field.path === path)?.value
/** A selected host's side of one setting; see `hosts` in `useSettingsScope`. */
export type SettingHost = { id: string; name: string; current: boolean } & (
  | { state: 'ready' | 'locked'; value: unknown; isDefault: boolean; schema: SettingSchema }
  | { state: 'unknown' }
  | { state: 'unreachable'; reason?: string }
)
interface Target {
  id: string
  name: string
  snapshot?: SettingsSnapshot
  error?: string
  /** This device is paired view-only on that host, so a save there would be refused. Advisory; the host decides. */
  viewOnly?: boolean
  /** This device lacks that host's Change settings permission, so a save there would be refused. Advisory too. */
  needsPermission?: boolean
  /** The host is offline and `snapshot` is what this device last read from it, at this time. */
  lastKnownAt?: number
}

/** What a page is mostly about (`SECTION_SCOPES`); a `host` page edits the host picked on it. */
export const pageScope = (section: string): SettingScope => {
  const id = settingsSectionOf(section)
  return id ? SECTION_SCOPES[id] : 'everywhere'
}
/**
 * Always this window's own host: Hosts and phones describes the current environment, Connectors and Skills act on the
 * window's own host, and Projects lists every host's projects itself, so the host chosen in the sidebar changes nothing.
 */
const CURRENT_ENVIRONMENT_SECTIONS: readonly string[] = ['remote', 'skills', 'projects']
export const isCurrentEnvironmentSection = (section: string) => CURRENT_ENVIRONMENT_SECTIONS.includes(section)

/**
 * What each host last read, for this window. A page of Settings reads from the host it edits and, on a page of shared
 * settings, from the linked hosts it compares with; shown from here at once and refreshed behind, the page does not
 * blank to "loading" on each switch, which on another host lasted a network round trip.
 */
const lastRead = new Map<string, Target>()
const rememberTargets = (entries: readonly Target[]) => {
  for (const entry of entries) if (entry.snapshot && !entry.error) lastRead.set(entry.id, entry)
}

/**
 * The hosts Settings reads and writes. Each setting goes where its scope says (`@ramu/shared/settingScopes`): an
 * `everywhere` change goes to every connected host in one save and waits for offline ones, a `hybrid` one to every host
 * without an override, a `device` one stays on this window's own host, and a `host` one goes to the host its page is
 * set to: `host` when Settings was opened for one (such as the host whose project asked for an account), else the host
 * the sidebar shows, else this window's own. With `only`, an every-host page was set to that one host: it shows that
 * host's own values and its shared settings go there alone.
 */
export function useSettingsScope(section: string, host?: string, only?: string) {
  const computers = useComputers()
  const current = computers?.current ?? ''
  const available = computers?.computers ?? [
    { id: '', name: t('This host'), local: true, status: 'connected' as const },
  ]
  const hasHost = (id: string | null | undefined): id is string =>
    !!id && available.some((computer) => computer.id === id)
  const scopeOfPage = pageScope(section)
  const single =
    scopeOfPage === 'everywhere' &&
    only !== undefined &&
    !isCurrentEnvironmentSection(section) &&
    (computers?.computers.length ?? 0) > 1 &&
    hasHost(only)
  // A device page is this window's own host. Elsewhere the page's own lists (memories, routines, identities) and its
  // `host` settings belong to the host it was opened for, or the one the sidebar shows; settings kept everywhere go to
  // every host whichever it is, or to the one host the page was set to. A host that was forgotten falls back to `current`.
  const target = single
    ? (only ?? current)
    : isCurrentEnvironmentSection(section) || scopeOfPage === 'device'
      ? current
      : hasHost(host)
        ? host
        : hasHost(computers?.scope)
          ? computers!.scope
          : current
  const compare = !isCurrentEnvironmentSection(section) && !single
  const [loaded, setLoaded] = useState<Target[]>([])
  const loadedRef = useRef<Target[]>(loaded)
  loadedRef.current = loaded
  const confirmedRoles = useRef(new Map<string, boolean>())
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [edited, setEdited] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  /** Where the last save landed, and what it could not write yet: held for offline hosts or refused. */
  const [outcome, setOutcome] = useState<
    (SettingWriteOutcome & { held: QueuedSettingWrite[]; refused: QueuedSettingWrite[] }) | null
  >(null)
  const dirty = useRef(false)
  const connections = JSON.stringify(computers?.computers.map(({ id, name, status }) => ({ id, name, status })) ?? [])
  const connected = (id: string) => available.some((computer) => computer.id === id && computer.status === 'connected')
  const named = (entry: Target): Target => {
    const name = available.find((computer) => computer.id === entry.id)?.name
    return name && name !== entry.name ? { ...entry, name } : entry
  }
  // The host being edited: saves and switches write here only.
  const targets = loaded.filter((entry) => entry.id === target).map(named)
  // Linked hosts to compare with. One that left or went offline drops out at once without re-reading the rest.
  const peers = loaded.filter((entry) => entry.id !== target && entry.snapshot && connected(entry.id)).map(named)
  const latest = useRef({ targets, peers })
  latest.current = { targets, peers }
  const selected = available.filter(
    (computer) => computer.id === target || (compare && computer.status === 'connected'),
  )
  // Keyed only on the hosts this page actually reads and their connection states, so adding, removing or renaming
  // unrelated hosts does not re-read settings or stall Settings actions.
  const selectedStatusKey = JSON.stringify(selected.map(({ id, status }) => [id, status]))
  const read = (id: string) => (id ? invoke('computers.settings.get', id) : invoke('settings.app.snapshot'))
  const loadedTarget = useRef<string | null>(null)
  const loadedRevision = useRef(-1)
  const [stale, setStale] = useState(false)
  /** Shows newly read or written hosts in place of what was shown for them; other hosts keep their cached reads. */
  const replace = (entries: readonly Target[]) => {
    for (const entry of entries) if (entry.snapshot && !entry.error) rememberHostSettings(entry.id, entry.snapshot)
    rememberTargets(entries)
    setLoaded((previous) => previous.map((entry) => entries.find((fresh) => fresh.id === entry.id) ?? entry))
  }
  useEffect(() => {
    const sameTarget = loadedTarget.current === target
    const explicitReload = loadedRevision.current !== revision
    if (dirty.current && sameTarget && !explicitReload) return
    let active = true
    const fetchOne = async ({ id, name }: { id: string; name: string }): Promise<Target> => {
      const status = available.find((computer) => computer.id === id)?.status
      if (status !== 'connected') {
        // A page set to one offline host shows what it last reported here, and its changes wait for it.
        const known = single && id === target ? lastKnownHostSettings(id) : undefined
        return known
          ? { id, name, snapshot: known.value, lastKnownAt: known.at }
          : { id, name, error: status === 'connecting' ? t('Connecting…') : t('This host is offline.') }
      }
      try {
        const snapshot = await read(id)
        rememberHostSettings(id, snapshot)
        // This computer's own role is always full access; another host may have paired this device view-only.
        const viewOnly = id
          ? await invokeOn(id, 'background.status').then(
              (status) =>
                status?.access === undefined ? (confirmedRoles.current.get(id) ?? false) : isViewOnly(status),
              () => confirmedRoles.current.get(id) ?? false,
            )
          : false
        confirmedRoles.current.set(id, viewOnly)
        const needsPermission =
          !!id &&
          !viewOnly &&
          (await invokeOn(id, 'device.permissions').then(
            (view) => !mayUse(view, 'settings', Date.now()),
            () => false,
          ))
        return {
          id,
          name,
          snapshot,
          ...(viewOnly ? { viewOnly } : {}),
          ...(needsPermission ? { needsPermission } : {}),
        }
      } catch (reason) {
        return { id, name, error: errorText(reason) }
      }
    }
    const targetConnected = available.find((computer) => computer.id === target)?.status === 'connected'
    if (sameTarget && !explicitReload) {
      const held = loadedRef.current
      const heldTarget = held.find((entry) => entry.id === target)
      const targetNeedsRead = targetConnected
        ? !heldTarget?.snapshot || heldTarget.lastKnownAt !== undefined
        : !heldTarget || (heldTarget.snapshot && heldTarget.lastKnownAt === undefined)
      const toFetch = selected.filter(({ id }) => {
        if (id === target) return targetNeedsRead
        const entry = held.find((item) => item.id === id)
        return !entry?.snapshot || entry.lastKnownAt !== undefined
      })
      const selectedIds = new Set(selected.map((entry) => entry.id))
      if (!toFetch.length) {
        // A peer left or disconnected, or `compare` flipped while `target` is already loaded: prune in place without re-fetching.
        if (held.some((entry) => !selectedIds.has(entry.id)))
          setLoaded((previous) => previous.filter((entry) => selectedIds.has(entry.id)))
        return
      }
      // Only newly connected peers are missing: read them in the background without stalling `target` or flashing loading.
      if (targetNeedsRead) {
        setStale(true)
        setError(null)
        setMessage(null)
      } else if (held.some((entry) => !selectedIds.has(entry.id))) {
        setLoaded((previous) => previous.filter((entry) => selectedIds.has(entry.id)))
      }
      void Promise.all(toFetch.map(fetchOne)).then((fetched) => {
        if (!active) return
        rememberTargets(fetched)
        const byId = new Map(fetched.map((entry) => [entry.id, entry]))
        if (targetNeedsRead) setStale(false)
        setLoaded((previous) => {
          const prevById = new Map(previous.map((entry) => [entry.id, entry]))
          return selected.flatMap(({ id }) => {
            const fresh = byId.get(id)
            const old = prevById.get(id)
            if (fresh) return [fresh.error && old?.snapshot && connected(id) ? old : fresh]
            return old ? [old] : []
          })
        })
        if (targetNeedsRead) {
          setLoading(false)
          setEdited(new Set())
        }
      })
      return () => {
        active = false
      }
    }
    // First read, host switch, or explicit reload: show cached values for this host at once while reading fresh ones behind.
    const cachedTarget = targetConnected ? lastRead.get(target) : undefined
    const seeded =
      !sameTarget && cachedTarget
        ? selected.flatMap(({ id, name }) => {
            const entry = lastRead.get(id)
            return entry ? [{ ...entry, name }] : []
          })
        : undefined
    if (seeded?.length) {
      loadedTarget.current = target
      setLoaded(seeded)
      setEdited(new Set())
      setLoading(false)
    }
    const refreshing = sameTarget || !!seeded?.length
    if (!refreshing) setLoading(true)
    else setStale(true)
    setError(null)
    setMessage(null)
    void Promise.all(selected.map(fetchOne)).then((next) => {
      if (active) {
        loadedTarget.current = target
        loadedRevision.current = revision
        setStale(false)
        setLoaded((previous) => {
          const merged = refreshing
            ? next.map((entry) =>
                entry.error ? (previous.find((old) => old.id === entry.id && old.snapshot) ?? entry) : entry,
              )
            : next
          rememberTargets(merged)
          return merged
        })
        setLoading(false)
        setEdited(new Set())
      }
    })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [target, compare, selectedStatusKey, revision] by design; the values it reads beyond these are current as of that run
  }, [target, compare, selectedStatusKey, revision])
  // A linked host that just joined is read behind the page (`stale`), not waited for.
  const ready = !loading && targets.length > 0 && targets.every((entry) => entry.snapshot && connected(entry.id))
  const primary = targets.find((entry) => entry.snapshot)
  const locked = (entry: Target) => !!entry.viewOnly || !!entry.needsPermission
  /** The page is set to one host that is offline, shown from what it last reported; changes wait for it. */
  const offline = targets.find((entry) => entry.lastKnownAt !== undefined && !connected(entry.id))
  /** Its settings can be changed: read from the host now, or held for the offline host the page is set to. */
  const editable = ready || (!loading && !!offline)
  // The changes this device holds for the page's host, applied when it connects.
  const heldKey = useSyncExternalStore(subscribeHeldSettings, heldSettingsKey)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `heldKey` is the stored queue, which changes whenever it does
  const held = useMemo(() => heldSettings(target), [heldKey, target])
  /**
   * Every host as the shared write planner sees it: those read now, and offline ones with what they said when last read
   * in this window. A host whose pairing was refused is left out; it takes nothing until paired again.
   */
  const scopeHosts = (): ScopeHost[] => {
    const now = [...latest.current.targets, ...latest.current.peers]
    const offline = compare
      ? available.filter(
          (computer) =>
            computer.status !== 'connected' &&
            computer.status !== 'rejected' &&
            !now.some((entry) => entry.id === computer.id),
        )
      : []
    return [
      ...now.map((entry) => ({
        id: entry.id,
        name: entry.name,
        online: !!entry.snapshot && connected(entry.id),
        locked: locked(entry),
        ...(entry.snapshot ? { settings: entry.snapshot.settings } : {}),
      })),
      ...offline.map((computer) => {
        const remembered = loaded.find((entry) => entry.id === computer.id)?.snapshot
        return {
          id: computer.id,
          name: computer.name,
          online: false,
          ...(remembered ? { settings: remembered.settings } : {}),
        }
      }),
    ]
  }
  /** Where the connected hosts stand on one setting: the value they share and the hosts holding another. */
  const spread = (path: string) => settingSpread(path, scopeHosts(), primary?.id)
  /**
   * The values the page shows: this host's, except that a setting kept on every host shows the value most hosts share,
   * so a row reads the same whichever host it was opened from and "Differs" names the odd ones out.
   */
  const preferences = useMemo(() => {
    const own = primary?.snapshot?.preferences ?? DEFAULT_APP_PREFERENCES
    // An offline host shows what it last reported with the changes held for it, as it will hold them once back.
    if (offline && primary?.snapshot) {
      const shown = structuredClone(own) as unknown as Record<string, unknown>
      for (const write of held)
        if (!write.path.startsWith('$')) setSettingValue(shown, write.path, structuredClone(write.value))
      return shown as unknown as AppPreferences
    }
    if (!primary?.snapshot || !peers.length) return own
    const shown = structuredClone(own) as unknown as Record<string, unknown>
    for (const field of primary.snapshot.settings) {
      const where = settingScope(field.path)
      if (field.path.startsWith('$') || (where !== 'everywhere' && where !== 'hybrid')) continue
      const shared = spread(field.path).value
      if (shared !== undefined && !sameValue(shared, field.value))
        setSettingValue(shown, field.path, structuredClone(shared))
    }
    return shown as unknown as AppPreferences
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the hosts' snapshots live in `loaded`; who is connected in `connections`
  }, [loaded, connections, target, heldKey])
  const snapshots = primary?.snapshot ? [primary.snapshot] : []
  const common = editable ? commonSettings(snapshots) : []
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [loaded] by design; the values it reads beyond these are current as of that run
  const catalogs = useMemo(() => intersectCatalogs(snapshots.map((snapshot) => snapshot.catalogs ?? [])), [loaded])
  const heldModels = offline ? held.find((write) => write.path === '$models') : undefined
  const models =
    (heldModels?.value as ModelPreferences | undefined) ?? primary?.snapshot?.models ?? recommendedSets(catalogs)
  const field = (path: string) => ({
    schema: common.find((entry) => entry.path === path)?.schema,
    disabled: !common.some((entry) => entry.path === path) || !editable || targets.some(locked),
  })
  /**
   * One setting on this host and each linked host, for its per-host popover: the value there and whether it is the
   * default, or why that host cannot take it (offline, view-only, an older Ramu that does not know the setting).
   */
  const hosts = (path: string): SettingHost[] =>
    [...targets, ...peers].map((entry) => {
      const base = { id: entry.id, name: entry.name, current: entry.id === current }
      if (!entry.snapshot) return { ...base, state: 'unreachable' as const, reason: entry.error }
      const definition = entry.snapshot.settings.find((field) => field.path === path)
      if (!definition) return { ...base, state: 'unknown' as const }
      const fallback = (definition.schema as { default?: unknown }).default
      return {
        ...base,
        state: locked(entry) ? ('locked' as const) : ('ready' as const),
        value: definition.value,
        isDefault: fallback !== undefined && sameValue(definition.value, fallback),
        schema: definition.schema,
      }
    })
  /**
   * The connected hosts holding another value than the one the row shows: "Differs" on an `everywhere` row, the
   * overrides on a `hybrid` one. Nothing for a setting kept on one host or this device. A `locked` host cannot be changed
   * from here.
   */
  const differing = (path: string): { id: string; name: string; locked: boolean; value: unknown }[] => {
    const where = settingScope(path)
    if (!primary?.snapshot || !ready || where === 'host' || where === 'device') return []
    return spread(path).differing
  }
  /**
   * The agent change still shown on this row: from the host Settings edits, until the person edits the row here or saves
   * it from anywhere.
   */
  const agentMark = (path: string) =>
    edited.has(path) ? undefined : primary?.snapshot?.agentMarks?.find((entry) => entry.path === path)
  const mark = (path: string) => {
    setEdited((current) => new Set([...current, path]))
    setMessage(null)
    setOutcome(null)
  }
  // Another page's save says nothing about this one.
  useEffect(() => setOutcome(null), [section])
  const reload = () => {
    dirty.current = false
    setEdited(new Set())
    setRevision((current) => current + 1)
  }
  const writeTo = (id: string, edits: SettingEdit[]) =>
    id ? invoke('computers.settings.patch', id, edits) : invoke('settings.app.patch', edits)
  const readFrom = (id: string) => (id ? invoke('computers.settings.get', id) : invoke('settings.app.snapshot'))
  /**
   * Saves the page's changes where each setting lives: every connected host for an `everywhere` one (offline hosts get
   * it when back), every host without an override for a `hybrid` one, the page's host or this device otherwise.
   */
  const save = async (draft: AppPreferences, modelDraft: ModelPreferences, paths: string[]) => {
    if (!editable || stale || saving) return false
    if (latest.current.targets.some((entry) => entry.viewOnly)) {
      setError(t(VIEW_ONLY_WRITE_NOTICE))
      return false
    }
    if (latest.current.targets.some((entry) => entry.needsPermission)) {
      setError(t('This device needs {0} on this host.', { 0: t('Change settings') }))
      return false
    }
    // A save that failed leaves its paths marked as edited, and a host refuses a setting named twice.
    const wanted = [...new Set([...paths, ...edited])]
    const offered = wanted.filter((path) => common.some((field) => field.path === path))
    // A setting the host stopped offering is reported, and doesn't keep the others from saving.
    const gone = wanted.filter((path) => !offered.includes(path))
    const outdated = gone.length ? t('Setting options changed. Reload before saving.') : null
    if (!offered.length && outdated) {
      setError(outdated)
      return false
    }
    const changes = offered.map((path) => ({
      path,
      value: path === '$models' ? modelDraft : settingValue(draft, path),
    }))
    setSaving(true)
    setError(null)
    setMessage(null)
    setOutcome(null)
    setEdited((current) => new Set([...current, ...paths]))
    const at = Date.now()
    const everyHost = scopeHosts()
    const overrides = Object.fromEntries(
      changes
        .filter((change) => settingScope(change.path) === 'hybrid')
        .map((change) => [change.path, spread(change.path).differing.map((entry) => entry.id)]),
    )
    const plan = planSettingWrites({
      changes,
      hosts: everyHost,
      editing: target,
      device: current,
      overrides,
      only: single ? target : undefined,
      at,
    })
    const entries = [...latest.current.targets, ...latest.current.peers]
    const written = await Promise.all(
      plan.writes.flatMap(({ host, edits }) => {
        const entry = entries.find((item) => item.id === host)
        if (!entry) return []
        return [
          (async (): Promise<{ target: Target; unsaved: SettingEdit[] }> => {
            let snapshot = entry.snapshot
            try {
              const { refused } = await patchSettingEdits(
                edits,
                async (batch) => void (snapshot = await writeTo(host, batch)),
                async () => void (snapshot = await readFrom(host)),
              )
              const unsaved = edits.filter((edit) => refused.some(({ path }) => path === edit.path))
              if (
                edits.some(
                  (edit) => !unsaved.includes(edit) && !sameValue(currentValue(snapshot!, edit.path), edit.value),
                )
              )
                throw new Error(t('This host did not save every setting. Reload and check its supported options.'))
              const reasons = [...new Set(refused.map(({ reason }) => failedSettingText(entry.name, reason)))]
              return { target: { ...entry, snapshot, error: reasons.join('\n') || undefined }, unsaved }
            } catch (reason) {
              return { target: { ...entry, error: failedSettingText(entry.name, reason) }, unsaved: edits }
            }
          })(),
        ]
      }),
    )
    const results = written.map((entry) => entry.target)
    replace(results)
    holdSettingWrites(plan.queued)
    if (offline) {
      // A setting put back to what the offline host last reported needs nothing held for it any more.
      const back = changes
        .map((change) => change.path)
        .filter((path) => !plan.queued.some((write) => write.host === target && write.path === path))
      discardHeldSettings(target, back)
      setEdited(new Set(gone))
      dirty.current = gone.length > 0
      setError(outdated)
      setSaving(false)
      return !outdated
    }
    const failed = results.filter((entry) => entry.error)
    const refused = written.flatMap(({ target, unsaved }) =>
      unsaved.map((edit) => ({ host: target.id, path: edit.path, value: edit.value, at })),
    )
    const result = writeOutcome(
      plan,
      everyHost,
      failed.map((entry) => entry.id),
    )
    // With one host there is nowhere else a change could have gone, so the plain line says enough.
    if (available.length > 1 || failed.length) setOutcome({ ...result, held: plan.queued, refused })
    else setMessage(t('Settings saved.'))
    const errors = [...failed.map((entry) => `${entry.name}: ${entry.error}`), ...(outdated ? [outdated] : [])]
    setError(errors.join('\n') || null)
    // Only what no host took stays marked as edited. Held changes are saved as far as this page goes: they apply on
    // their own when the host is back.
    const unsaved = new Set([...refused.map((write) => write.path), ...gone])
    setEdited((marked) => new Set([...marked].filter((path) => unsaved.has(path))))
    if (!unsaved.size) dirty.current = false
    setSaving(false)
    return !errors.length
  }
  /** Lets go of what a save could not write: the page shows what the hosts hold again. */
  const dismiss = () => {
    setOutcome(null)
    setError(null)
    reload()
  }
  /** Drops the change held for one setting on the page's offline host; the row shows what the host last reported. */
  const discard = (path: string) => {
    discardHeldSettings(target, [path])
    reload()
  }
  // The changes held for the page's host were applied when it connected: read it again to show them as it holds them.
  const heldBefore = useRef(held.length)
  useEffect(() => {
    if (heldBefore.current && !held.length && connected(target)) reload()
    heldBefore.current = held.length
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the held changes for this host come and go
  }, [held.length, target])
  /** Tries again what the last save could not write: refused writes, and held ones for hosts connected again. */
  const retry = async () => {
    if (!outcome) return
    holdSettingWrites(outcome.refused)
    const hostsLeft = [...new Set([...outcome.held, ...outcome.refused].map((write) => write.host))]
    const applied = await Promise.all(
      hostsLeft.map(async (id) => ({
        id,
        done: connected(id) && (await applyHeldSettings(id, available.find((entry) => entry.id === id)?.name)),
      })),
    )
    const done = new Set(applied.filter((entry) => entry.done).map((entry) => entry.id))
    const name = (id: string) => available.find((computer) => computer.id === id)?.name ?? id
    const doneNames = new Set([...done].map(name))
    setOutcome({
      saved: [...outcome.saved, ...doneNames],
      queued: outcome.queued.filter((entry) => !doneNames.has(entry)),
      failed: outcome.failed.filter((entry) => !doneNames.has(entry)),
      held: outcome.held.filter((write) => !done.has(write.host)),
      refused: outcome.refused.filter((write) => !done.has(write.host)),
    })
    if (done.size) {
      setError(null)
      setRevision((value) => value + 1)
    }
  }
  /** Writes settings on the given hosts where they differ, keeping what each had so Undo puts every host back. */
  const patchHosts = async (
    entries: readonly Target[],
    values: [path: string, value: unknown][],
  ): Promise<{ results: Target[]; undo: () => Promise<void> }> => {
    const changed: { id: string; edits: SettingEdit[] }[] = []
    const write = writeTo
    const results = await Promise.all(
      entries.map(async (entry): Promise<Target> => {
        if (!entry.snapshot) return entry
        try {
          const edits = values.flatMap(([path, value]): SettingEdit[] => {
            const definition = entry.snapshot!.settings.find((field) => field.path === path)
            if (!definition) throw new Error(t('Setting options changed. Reload before saving.'))
            return sameValue(definition.value, value)
              ? []
              : [{ path, schema: definition.schema, before: definition.value, value }]
          })
          if (!edits.length) return entry
          const snapshot = await write(entry.id, edits)
          changed.push({ id: entry.id, edits })
          return { ...entry, snapshot, error: undefined }
        } catch (reason) {
          return { ...entry, error: failedSettingText(entry.name, reason) }
        }
      }),
    )
    replace(results)
    const failed = results.filter((entry) => entry.error)
    setError(failed.length ? failed.map((entry) => `${entry.name}: ${entry.error}`).join('\n') : null)
    const undo = async () => {
      const restored = await Promise.all(
        changed.map(async ({ id, edits }) => ({
          id,
          snapshot: await write(
            id,
            edits.map((edit) => ({ ...edit, before: edit.value, value: edit.before })),
          ),
        })),
      )
      setLoaded((current) => {
        const next = current.map((entry) => {
          const back = restored.find((item) => item.id === entry.id)
          return back ? { ...entry, snapshot: back.snapshot } : entry
        })
        rememberTargets(next)
        return next
      })
    }
    return { results, undo }
  }
  /** Saves `values` on `entries` at once; the result's `undo` puts each back. Throws the first host's refusal. */
  const applyOn = async (entries: readonly Target[], values: [path: string, value: unknown][]) => {
    const { results, undo } = await patchHosts(entries, values)
    const failed = results.find((entry) => entry.error)
    if (failed) throw new Error(`${failed.name}: ${failed.error}`)
    return undo
  }
  /**
   * Gives each host that differs, and that this device may change, the value the row shows (the one most hosts share);
   * saved at once, with one `undo` for them all.
   */
  const match = async (paths: readonly string[]) => {
    if (!primary?.snapshot) throw new Error(t('Select a connected host.'))
    const values = paths.map((path): [string, unknown] => [path, spread(path).value])
    const writable = new Set(
      paths.flatMap((path) => differing(path).flatMap((entry) => (entry.locked ? [] : [entry.id]))),
    )
    const entries = [...latest.current.targets, ...latest.current.peers].filter((entry) => writable.has(entry.id))
    if (!entries.length) throw new Error(t('Read only from here'))
    return applyOn(entries, values)
  }
  /** Gives one host its own value of a `hybrid` setting, saved at once; the result's `undo` puts it back. */
  const setOverride = async (path: string, host: string, value: unknown) => {
    const entry = [...latest.current.targets, ...latest.current.peers].find((item) => item.id === host)
    if (!entry?.snapshot) throw new Error(t('This host is offline.'))
    if (locked(entry)) throw new Error(t('Read only from here'))
    return applyOn([entry], [[path, value]])
  }
  /** Puts a host back on the value every host shares. */
  const removeOverride = (path: string, host: string) => setOverride(path, host, spread(path).value)
  const status =
    outcome && outcome.saved.length + outcome.queued.length + outcome.failed.length ? writeStatus(outcome, t) : null
  return {
    target,
    /** The every-host page was set to `target` alone. */
    single,
    /** The page's host is offline: when it last reported the values shown, and its name. */
    lastKnown: offline ? { at: offline.lastKnownAt!, name: offline.name } : undefined,
    /** The values can be changed: the host is read now, or it is offline and the changes wait for it. */
    editable,
    /** The change held for a setting until the page's offline host connects. */
    held: (path: string) => (offline ? held.find((write) => write.path === path) : undefined),
    discard,
    match,
    setOverride,
    removeOverride,
    retry,
    /** The line a save leaves: where it landed and what waits; null until a save on more than one host. */
    status,
    /** Where a setting lives (`@ramu/shared/settingScopes`), and what this page is mostly about. */
    scopeOf: settingScope,
    pageScope: scopeOfPage,
    /** The connected hosts, for the host switcher of a page about one machine. */
    connectedHosts: available.filter((computer) => computer.status === 'connected'),
    section,
    targets,
    peers,
    available,
    preferences,
    models,
    catalogs,
    currentId: current,
    primaryId: primary?.id,
    /** The edited host, by name, when this device is view-only there; saving is refused, so it is not offered. */
    readOnlyHosts: targets.filter((entry) => entry.viewOnly).map((entry) => entry.name),
    /** The edited host when this device may read its settings but needs Change settings to save them. */
    permissionHosts: targets.filter((entry) => entry.needsPermission && entry.id).map((entry) => entry.id!),
    loading,
    stale,
    ready,
    saving,
    error,
    message,
    field,
    hosts,
    differing,
    agentMark,
    mark,
    edited,
    save,
    reload,
    dismiss,
    dirty,
    setError,
    loadKey: `${target}:${revision}`,
  }
}

/** How long a call waits for the hosts' settings to load before it is refused. */
const SETTLE_TIMEOUT_MS = 20_000
const SETTLE_POLL_MS = 50

/**
 * A setting's control: it marks the setting edited, and outside a compact row disables the control and says so when
 * this device may only view. Where the setting stands on each host goes beside its title (`SettingTitleHosts`).
 */
export function SettingsField({
  path,
  children,
  compact = false,
}: {
  path: string
  children: ReactNode
  compact?: boolean
}) {
  const scope = useContext(SettingsScopeContext)
  if (!scope) return <>{children}</>
  const state = scope.field(path)
  return (
    <SettingsFieldContext.Provider value={{ path, ...state, mark: () => scope.mark(path) }}>
      {!compact && state.disabled && scope.readOnlyHosts.length > 0 && (
        <span className="text-caption text-muted-foreground">{t(VIEW_ONLY_WRITE_NOTICE)}</span>
      )}
      {compact ? (
        children
      ) : (
        <fieldset disabled={state.disabled} className="contents">
          {children}
        </fieldset>
      )}
    </SettingsFieldContext.Provider>
  )
}

/** Beside a setting's title: where it stands on each selected host, and whether an agent or the person changed it. */
export function SettingTitleHosts({ path }: { path: string }) {
  const scope = useContext(SettingsScopeContext)
  return scope ? (
    <>
      <SettingHosts path={path} scope={scope} inline />
      <ChangeMark path={path} scope={scope} />
      <HeldMark path={path} scope={scope} />
    </>
  ) : null
}

/** Under a setting's description: a view-only notice when saving is refused. */
export function SettingsFieldNotice({ path }: { path: string }) {
  const scope = useContext(SettingsScopeContext)
  if (!scope?.field(path).disabled || !scope.readOnlyHosts.length) return null
  return <span className="block mt-1 text-caption text-muted-foreground">{t(VIEW_ONLY_WRITE_NOTICE)}</span>
}

// Only the settings reads allowed by the host's viewer boundary. A method's suffix is not access evidence.
const VIEWER_SETTINGS_READS = new Set([
  'background.status',
  'settings.app.get',
  'settings.app.snapshot',
  'preferences.layers.get',
  'settings.models.get',
])

/**
 * Machine actions use the same explicit target; bulk preference edits never run an action on an arbitrary computer.
 * Outside Settings, such as in Customize, the target is the host that part of the window shows.
 */
export function useSettingsInvoke(): typeof invoke {
  const scope = useContext(SettingsScopeContext)
  const host = useHostId()
  const scoped = useScopedInvoke(scope)
  return scope || host === ownHostId() ? scoped : invokerFor(host)
}
/** The same routing for the settings panel itself, which owns the scope rather than reading it from context. */
export function useScopedInvoke(scope: SettingsScope | null): typeof invoke {
  const current = useRef(scope)
  current.current = scope
  const origin = scope?.primaryId
  const scoped = scope !== null
  // Access, not the snapshot: saving a setting or a refresh hands back new `targets` with the same hosts and roles, and a
  // new route then would make every screen load again. An explicit reload remounts the page itself (`loadKey`).
  const access = scope?.targets.map((entry) => `${entry.id}:${!!entry.viewOnly}`).join('\n')
  // Forwards whatever method a settings screen calls; the typed `invoke` it returns checks the call site.
  const forward = invoke as unknown as (method: string, ...args: unknown[]) => Promise<unknown>
  return useMemo(() => {
    return (async (method: string, ...args: unknown[]) => {
      if (method.startsWith('computers.')) return forward(method, ...args)
      let scope = current.current
      const waited = !!scope && (scope.loading || scope.stale)
      // Calls made while the hosts' settings are (re)loading wait for them, so a screen opened or reloaded at that
      // moment gets its data instead of a "select a host" refusal that would stay on screen after the load finished.
      for (
        const until = Date.now() + SETTLE_TIMEOUT_MS;
        scope && (scope.loading || scope.stale) && Date.now() < until;
      ) {
        await new Promise((resume) => setTimeout(resume, SETTLE_POLL_MS))
        scope = current.current
      }
      // A call that waited for the first load had no host yet; one that did not must still be for the host it saw.
      const moved = waited && origin === undefined ? false : (scope?.primaryId ?? null) !== (origin ?? null)
      if (moved || (scope !== null) !== scoped)
        throw new Error(t('The selected host changed. Reopen this action before continuing.'))
      if (!scope) return forward(method, ...args)
      if (!scope.ready || scope.stale) throw new Error(t('Select a connected host.'))
      const id = scope.primaryId
      if (scope.targets.find((entry) => entry.id === id)?.viewOnly && !VIEWER_SETTINGS_READS.has(method))
        throw new Error(t(VIEW_ONLY_WRITE_NOTICE))
      return id ? invoke('computers.settings.invoke', id, method, args) : forward(method, ...args)
    }) as typeof invoke
    // eslint-disable-next-line react-hooks/exhaustive-deps -- route identity invalidates host-bound loads; retained callbacks read live access above.
  }, [origin, scoped, scope?.target, scope?.ready, access])
}

/** The events of the host being set up: a linked host's own, so its pages follow it as this computer's do. */
export function useSettingsEvents(): typeof ramu.on {
  const scope = useContext(SettingsScopeContext)
  const computers = useComputers()
  const other = scope?.primaryId && scope.primaryId !== computers?.current ? scope.primaryId : null
  return useMemo<typeof ramu.on>(
    () =>
      other
        ? (event, listener) => (isHostPushChannel(event) ? eventsOf(other)(event, listener as never) : () => {})
        : ramu.on,
    [other],
  )
}

/** What each page last read from each host, for this window; see `useRemembered`. */
const remembered = new Map<string, unknown>()

/**
 * State for something a Settings page reads from the host when it opens (a status, a list of checks). It starts from
 * what the same page last read from the same host, and the fresh read replaces it when it arrives, so coming back to a
 * page does not show "Checking…" and then grow again; on another host that lasted a network round trip each visit.
 * `name` tells the page's readings apart. A host never read still starts from `initial`.
 */
export function useRemembered<T>(name: string, initial: T): [T, (next: T | ((previous: T) => T)) => void] {
  const scope = useContext(SettingsScopeContext)
  const key = `${scope?.target ?? ''}\n${name}`
  const stored = (): T => (remembered.has(key) ? (remembered.get(key) as T) : initial)
  const [state, setState] = useState(() => ({ key, value: stored() }))
  const value = state.key === key ? state.value : stored()
  const set = useCallback(
    (next: T | ((previous: T) => T)) =>
      setState((previous) => {
        const base = previous.key === key ? previous.value : remembered.has(key) ? (remembered.get(key) as T) : initial
        const value = typeof next === 'function' ? (next as (previous: T) => T)(base) : next
        remembered.set(key, value)
        return { key, value }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `initial` only seeds a host never read; a new literal each render must not remake the setter
    [key],
  )
  return [value, set]
}
