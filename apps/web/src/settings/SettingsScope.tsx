import { SettingsFieldContext } from './settingsField'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AppPreferences, ModelPreferences } from '@ramu/shared/types'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import {
  commonSettings,
  intersectCatalogs,
  sameValue,
  settingValue,
  type SettingEdit,
  type SettingSchema,
  type SettingsSnapshot,
} from '@ramu/shared/settingsCompatibility'
import { SettingHosts } from './SettingHosts'
import { ChangeMark } from './ChangeMark'
import { recommendedSets } from '@ramu/shared/providers/modelDefaults'
import { invoke, invokeOn, ramu } from '../ipc'
import { isViewOnly, VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { mayUse } from '@ramu/shared/devicePermissions'
import { useComputers, statusText } from '../workspace/computers'
import { errorText } from '../lib/errors'
import { Dropdown } from '../Menu'
import { t } from '../i18n'

export type SettingsScope = ReturnType<typeof useSettingsScope>
export const SettingsScopeContext = createContext<SettingsScope | null>(null)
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
}

/**
 * These pages configure one machine (binaries, login, service, network, its screen and its test devices), so "all
 * environments" has no meaning: offered there, it only drew a page asking to choose one host.
 */
const SINGLE_ENVIRONMENT_SECTIONS: readonly string[] = [
  'providers',
  'computer',
  'devices',
  'agent-setup',
  'connectors',
  'identities',
  'system',
  'about',
  'remote',
]
/**
 * Not selectable: Hosts and phones describes the current environment, Connectors and Skills act on the window's own
 * host, and Usage and limits reads every host at once.
 */
const CURRENT_ENVIRONMENT_SECTIONS: readonly string[] = ['remote', 'connectors', 'skills', 'usage']
export const isSingleEnvironmentSection = (section: string) => SINGLE_ENVIRONMENT_SECTIONS.includes(section)
export const isCurrentEnvironmentSection = (section: string) => CURRENT_ENVIRONMENT_SECTIONS.includes(section)

/** `host` opens on that host, such as the one whose project asked for an account; otherwise on all hosts. */
/**
 * What each choice of host last read, for this window. A page of Settings reads from this computer, the chosen host or
 * every host, so moving between pages changes where it reads; shown from here at once and refreshed behind, the page
 * does not blank to "loading" on each change, which on another host lasted a network round trip.
 */
const lastRead = new Map<string, Target[]>()

export function useSettingsScope(section: string, host?: string) {
  const computers = useComputers()
  const [requested, setTarget] = useState(host ?? 'all')
  const current = computers?.current ?? ''
  const target = isCurrentEnvironmentSection(section)
    ? current
    : requested === 'all' && isSingleEnvironmentSection(section)
      ? current
      : requested
  const [loadedTargets, setTargets] = useState<Target[]>([])
  const confirmedRoles = useRef(new Map<string, boolean>())
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [edited, setEdited] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const dirty = useRef(false)
  const connections = JSON.stringify(computers?.computers.map(({ id, name, status }) => ({ id, name, status })) ?? [])
  const available = computers?.computers ?? [
    { id: '', name: t('This host'), local: true, status: 'connected' as const },
  ]
  const connected = (id: string) => available.some((computer) => computer.id === id && computer.status === 'connected')
  // Under All hosts, a host that left or went offline drops out of what shows at once, while the others stay on screen
  // as the hosts are read again; a page never blanks because a host was added or removed.
  const targets = target === 'all' ? loadedTargets.filter((entry) => connected(entry.id)) : loadedTargets
  const latestTargets = useRef(targets)
  latestTargets.current = targets
  const selected = available.filter((computer) =>
    target === 'all' ? computer.status === 'connected' : computer.id === target,
  )
  const read = (id: string) => (id ? invoke('computers.settings.get', id) : invoke('settings.app.snapshot'))
  const loadedTarget = useRef<string | null>(null)
  const [stale, setStale] = useState(false)
  useEffect(() => {
    if (dirty.current && loadedTarget.current === target) return
    let active = true
    // Any reload keeps showing the current values until the new ones arrive, and a host read before shows what it last
    // read; only a host never read in this window shows loading.
    const remembered = loadedTarget.current === target ? undefined : lastRead.get(target)
    if (remembered) {
      loadedTarget.current = target
      setTargets(remembered)
      setEdited(new Set())
      setLoading(false)
    }
    const refreshing = loadedTarget.current === target
    if (!refreshing) setLoading(true)
    else setStale(true)
    setError(null)
    setMessage(null)
    void Promise.all(
      selected.map(async ({ id, name }): Promise<Target> => {
        if (available.find((computer) => computer.id === id)?.status !== 'connected')
          return { id, name, error: t('This host is offline.') }
        try {
          const snapshot = await read(id)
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
      }),
    ).then((next) => {
      if (active) {
        loadedTarget.current = target
        setStale(false)
        setTargets((previous) => {
          const merged = refreshing
            ? next.map((entry) =>
                entry.error ? (previous.find((old) => old.id === entry.id && old.snapshot) ?? entry) : entry,
              )
            : next
          lastRead.set(target, merged)
          return merged
        })
        setLoading(false)
        setEdited(new Set())
      }
    })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [target, connections, revision] by design; the values it reads beyond these are current as of that run
  }, [target, connections, revision])
  // A host that just joined is read behind the page (`stale`), not waited for.
  const ready = !loading && targets.length > 0 && targets.every((entry) => entry.snapshot && connected(entry.id))
  const primary =
    targets.find((entry) => entry.id === computers?.current && entry.snapshot) ??
    targets.find((entry) => entry.snapshot)
  const preferences = primary?.snapshot?.preferences ?? DEFAULT_APP_PREFERENCES
  const snapshots = targets.flatMap((entry) => (entry.snapshot ? [entry.snapshot] : []))
  const common = ready ? commonSettings(snapshots) : []
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [])), [targets] by design; the values it reads beyond these are current as of that run
  const catalogs = useMemo(() => intersectCatalogs(snapshots.map((snapshot) => snapshot.catalogs ?? [])), [targets])
  const models = primary?.snapshot?.models ?? recommendedSets(catalogs)
  const field = (path: string) => {
    const definition = common.find((entry) => entry.path === path)
    let schema = definition?.schema
    const account = /^providerBinaries\.([^.]+)\.accountId$/.exec(path)
    // With one computer the picker's own options already include unsaved accounts; a saved-state filter would hide them.
    if (schema && account && snapshots.length > 1) {
      const options = snapshots.map((snapshot) => [
        'default',
        ...(
          (
            snapshot.preferences?.providerBinaries as
              Record<string, { accounts?: { id: string; enabled?: boolean }[] }> | undefined
          )?.[account[1]!]?.accounts ?? []
        )
          .filter((entry) => entry.enabled !== false)
          .map((entry) => entry.id),
      ])
      schema = { ...schema, enum: (options[0] ?? []).filter((id) => options.every((list) => list.includes(id))) }
    }
    return {
      schema,
      disabled: !definition || !ready || targets.some((entry) => entry.viewOnly || entry.needsPermission),
      mixed:
        !edited.has(path) &&
        snapshots.some((snapshot) => !sameValue(currentValue(snapshot, path), currentValue(primary!.snapshot!, path))),
    }
  }
  /**
   * One setting on each selected host, for its per-host popover: the value there and whether it is the default, or why
   * that host cannot take it (offline, view-only, an older Ramu that does not know the setting).
   */
  const hosts = (path: string): SettingHost[] =>
    targets.map((entry) => {
      const base = { id: entry.id, name: entry.name, current: entry.id === (computers?.current ?? '') }
      if (!entry.snapshot) return { ...base, state: 'unreachable' as const, reason: entry.error }
      const definition = entry.snapshot.settings.find((field) => field.path === path)
      if (!definition) return { ...base, state: 'unknown' as const }
      const fallback = (definition.schema as { default?: unknown }).default
      return {
        ...base,
        state: entry.viewOnly || entry.needsPermission ? ('locked' as const) : ('ready' as const),
        value: definition.value,
        isDefault: fallback !== undefined && sameValue(definition.value, fallback),
        schema: definition.schema,
      }
    })
  /**
   * The agent change still shown on this row: from the host Settings shows, until the person edits the row here or
   * saves it from anywhere.
   */
  const agentMark = (path: string) =>
    edited.has(path) ? undefined : primary?.snapshot?.agentMarks?.find((entry) => entry.path === path)
  const mark = (path: string) => {
    setEdited((current) => new Set([...current, path]))
    setMessage(null)
  }
  const reload = () => {
    dirty.current = false
    setEdited(new Set())
    setRevision((current) => current + 1)
  }
  const save = async (draft: AppPreferences, modelDraft: ModelPreferences, paths: string[]) => {
    if (!ready || stale || saving) return false
    if (latestTargets.current.some((entry) => entry.viewOnly)) {
      setError(t(VIEW_ONLY_WRITE_NOTICE))
      return false
    }
    if (latestTargets.current.some((entry) => entry.needsPermission)) {
      setError(t('This device needs {0} on this host.', { 0: t('Change settings') }))
      return false
    }
    setSaving(true)
    setError(null)
    setMessage(null)
    setEdited((current) => new Set([...current, ...paths]))
    const values = new Map(
      [...paths, ...edited].map((path) => [path, path === '$models' ? modelDraft : settingValue(draft, path)]),
    )
    const results = await Promise.all(
      targets.map(async (entry) => {
        try {
          const edits = [...values]
            .map(([path, value]) => {
              const definition = entry.snapshot!.settings.find((field) => field.path === path)
              if (!definition || !common.some((field) => field.path === path))
                throw new Error(t('Setting options changed. Reload before saving.'))
              return { path, schema: definition.schema, before: definition.value, value }
            })
            .filter((edit) => !sameValue(edit.before, edit.value))
          const snapshot = edits.length
            ? entry.id
              ? await invoke('computers.settings.patch', entry.id, edits)
              : await invoke('settings.app.patch', edits)
            : entry.snapshot!
          if (edits.some((edit) => !sameValue(currentValue(snapshot, edit.path), edit.value)))
            throw new Error(t('This host did not save every setting. Reload and check its supported options.'))
          return { ...entry, snapshot, error: undefined }
        } catch (reason) {
          return { ...entry, error: errorText(reason) }
        }
      }),
    )
    setTargets(results)
    // What other choices of host last read is older than this save: they read again when shown.
    lastRead.clear()
    lastRead.set(target, results)
    const failed = results.filter((entry) => entry.error)
    setMessage(t('Settings saved on {0} hosts.', { 0: results.length - failed.length }))
    setError(failed.length ? failed.map((entry) => `${entry.name}: ${entry.error}`).join('\n') : null)
    if (!failed.length) {
      setEdited(new Set())
      dirty.current = false
    }
    setSaving(false)
    return !failed.length
  }
  /** Writes settings on the hosts that differ, keeping what each had so Undo puts every host back as it was. */
  const patchHosts = async (
    wanted: (entry: Target) => [path: string, value: unknown][],
  ): Promise<{ results: Target[]; undo: () => Promise<void> }> => {
    const changed: { id: string; edits: SettingEdit[] }[] = []
    const write = (id: string, edits: SettingEdit[]) =>
      id ? invoke('computers.settings.patch', id, edits) : invoke('settings.app.patch', edits)
    const results = await Promise.all(
      latestTargets.current.map(async (entry): Promise<Target> => {
        if (!entry.snapshot) return entry
        try {
          const edits = wanted(entry).flatMap(([path, value]): SettingEdit[] => {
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
          return { ...entry, error: errorText(reason) }
        }
      }),
    )
    setTargets(results)
    lastRead.clear()
    lastRead.set(target, results)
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
      setTargets((current) => {
        const next = current.map((entry) => {
          const back = restored.find((item) => item.id === entry.id)
          return back ? { ...entry, snapshot: back.snapshot } : entry
        })
        lastRead.clear()
        lastRead.set(target, next)
        return next
      })
    }
    return { results, undo }
  }
  /**
   * A switch or a choice, saved at once on every selected host without Save; the result's `undo` puts each host back.
   * Refused, like Save, where this device may only view or lacks Change settings.
   */
  const apply = async (values: [path: string, value: unknown][]) => {
    if (!ready || stale) throw new Error(t('Select a connected host.'))
    if (latestTargets.current.some((entry) => entry.viewOnly)) throw new Error(t(VIEW_ONLY_WRITE_NOTICE))
    if (latestTargets.current.some((entry) => entry.needsPermission))
      throw new Error(t('This device needs {0} on this host.', { 0: t('Change settings') }))
    const { results, undo } = await patchHosts(() => values)
    const failed = results.find((entry) => entry.error)
    if (failed) throw new Error(`${failed.name}: ${failed.error}`)
    return undo
  }
  /** Gives every selected host the value the host Settings shows has, saved at once. */
  const match = async (path: string) => {
    const source = primary?.snapshot && currentValue(primary.snapshot, path)
    return apply([[path, source]])
  }
  return {
    target,
    setTarget,
    apply,
    match,
    section,
    targets,
    available,
    preferences,
    models,
    catalogs,
    currentId: computers?.current ?? '',
    primaryId: primary?.id,
    /** Names of the selected hosts where this device is view-only; saving there is refused, so it is not offered. */
    readOnlyHosts: targets.filter((entry) => entry.viewOnly).map((entry) => entry.name),
    /** Selected hosts where this device may read settings but needs Change settings to save them. */
    permissionHosts: targets.filter((entry) => entry.needsPermission && entry.id).map((entry) => entry.id!),
    loading,
    stale,
    ready,
    saving,
    error,
    message,
    field,
    hosts,
    agentMark,
    mark,
    edited,
    save,
    reload,
    dirty,
    setError,
    revision,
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
 * Whether machine actions (connecting an account, saving a token) have one host to run on: they never run under All
 * hosts while several are selected, so the screen offers them only once a single host is chosen.
 */
export function useSingleSettingsHost(): boolean {
  const scope = useContext(SettingsScopeContext)
  return !scope || scope.target !== 'all' || scope.targets.length <= 1
}

/** Machine actions use the same explicit target; bulk preference edits never run an action on an arbitrary computer. */
export function useSettingsInvoke(): typeof invoke {
  return useScopedInvoke(useContext(SettingsScopeContext))
}
/** The same routing for the settings panel itself, which owns the scope rather than reading it from context. */
export function useScopedInvoke(scope: SettingsScope | null): typeof invoke {
  const current = useRef(scope)
  current.current = scope
  const origin = scope?.primaryId
  const scoped = scope !== null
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
      const readOnly =
        /\.(get|list|status|history|catalog|connections)$/.test(method) ||
        [
          'advisor.claude',
          'abilities.checks',
          'abilities.mcpTools',
          'forge.gitlab',
          'forge.bitbucket',
          'forge.azure',
        ].includes(method)
      if (scope.target === 'all' && scope.targets.length > 1 && !readOnly)
        throw new Error(t('Choose one host in the settings header for this action.'))
      const id = scope.primaryId
      if (scope.targets.find((entry) => entry.id === id)?.viewOnly && !VIEWER_SETTINGS_READS.has(method))
        throw new Error(t(VIEW_ONLY_WRITE_NOTICE))
      return id ? invoke('computers.settings.invoke', id, method, args) : forward(method, ...args)
    }) as typeof invoke
    // eslint-disable-next-line react-hooks/exhaustive-deps -- route identity invalidates host-bound loads; retained callbacks read live access above.
  }, [origin, scoped, scope?.target, scope?.ready, scope?.stale, scope?.revision, scope?.targets])
}

const NO_SETTINGS_EVENTS: typeof ramu.on = () => () => {}

export function useSettingsEvents(): typeof ramu.on {
  const scope = useContext(SettingsScopeContext)
  const computers = useComputers()
  return scope?.primaryId && scope.primaryId !== computers?.current ? NO_SETTINGS_EVENTS : ramu.on
}

export function SettingsTargetSelector({ disabled }: { disabled: boolean }) {
  const scope = useContext(SettingsScopeContext)
  if (!scope) return null
  if (isCurrentEnvironmentSection(scope.section)) return null
  const options = [
    ...(isSingleEnvironmentSection(scope.section) ? [] : [{ value: 'all', label: t('All hosts') }]),
    ...scope.available.map((computer) => ({
      value: computer.id,
      label: `${computer.name}${computer.status !== 'connected' ? ` · ${statusText(computer.status)}` : ''}`,
    })),
  ]
  return (
    <div className="flex flex-none items-center gap-2 text-control">
      <span className="whitespace-nowrap text-muted-foreground">{t('Apply settings to')}</span>
      <Dropdown
        label={t('Settings environment')}
        value={scope.target}
        options={options}
        onChange={scope.setTarget}
        disabled={disabled || scope.saving}
        className="min-w-[180px] max-w-[260px]"
      />
    </div>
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
