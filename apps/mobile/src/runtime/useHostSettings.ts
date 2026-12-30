import { withPairedSettings } from '@ramu/shared/chat/noticeRouting'
import { useSay } from '../i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentSettingMark, SettingsSnapshot, SharedSetting } from '@ramu/shared/settingsCompatibility'
import {
  parseLastKnown,
  rememberLastKnown,
  settingSpread,
  settingsSaveError,
  type ScopeHost,
  type SettingWritePlan,
} from '@ramu/shared/settingScopes'
import { useStore } from './store'
import { showError, showToast } from './toast'
import { catalogEntryFor } from '@ramu/shared/settingsCatalog'
import { applyValue, buildEdit, looseInvoke, settingsSaver, type SettingsHost } from './settingsModel'
import {
  LAST_KNOWN_KEY,
  SETTING_QUEUE_KEY,
  discardWrites,
  planScopedWrites,
  hasQueuedWrites,
  queueWrites,
  queuedFor,
  scopeHosts,
} from './settingScopeWrites'

type Values = readonly (readonly [path: string, value: unknown])[]

/** How the last change to a row went across hosts, for the line under it. */
export interface RowWrite {
  plan: SettingWritePlan
  hosts: ScopeHost[]
  failed: string[]
  values: Values
}

/** Tells apart each copy of a host's preferences the store holds; a new copy means its settings changed. */
const copies = new WeakMap<object, number>()
let copyCount = 0
const copyOf = (preferences: object | undefined) => {
  if (!preferences) return 0
  if (!copies.has(preferences)) copies.set(preferences, ++copyCount)
  return copies.get(preferences)!
}

export type HostSettingsState =
  | { status: 'offline' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** `marks`: rows an agent changed that the person has not changed since. */
  | { status: 'ready'; settings: SharedSetting[]; marks: AgentSettingMark[] }

/**
 * The shared preferences of the host a Settings page shows, edited live across every host this phone uses: a change
 * goes where its setting lives (`@ramu/shared/settingScopes`), shows at once, is saved on each host against what it
 * last confirmed, and snaps back on a host that refuses it. Changes for an offline host wait in this phone's storage.
 * With `only`, the person chose this one host for the page: its own values show, and shared settings go to it alone;
 * when that host is offline, the page shows what it last reported here and its changes wait for it.
 */
export function useHostSettings(computerId: string, only = false, enabled = true) {
  const store = useStore()
  const storeRef = useRef(store)
  storeRef.current = store
  const say = useSay()
  const online = enabled && store.computers.find((computer) => computer.id === computerId)?.status === 'online'
  const [state, setState] = useState<HostSettingsState>({ status: online ? 'loading' : 'offline' })
  const lastReady = useRef<{ host: string; snapshot: SettingsSnapshot } | null>(null)
  const generation = useRef(0)
  const call = looseInvoke(store.invoke)
  const host = ((method: string, ...args: unknown[]) => call(computerId, method, ...args)) as SettingsHost
  const hostRef = useRef(host)
  hostRef.current = host
  const sayRef = useRef(say)
  sayRef.current = say
  const saverRef = useRef<ReturnType<typeof settingsSaver> | null>(null)
  const saver = (saverRef.current ??= settingsSaver(() => hostRef.current, {
    show: (snapshot) => {
      lastReady.current = { host: computerIdRef.current, snapshot }
      setState({ status: 'ready', settings: snapshot.settings, marks: snapshot.agentMarks ?? [] })
    },
    saved: (values, before, undoing) => {
      // Undo saves what the change replaced; Undo itself offers none.
      if (undoing) return
      const say = sayRef.current
      const title = values.length === 1 ? catalogEntryFor(values[0]![0])?.title : undefined
      showToast(title ? say('{0} changed', { 0: say(title) }) : say('Settings changed'), {
        label: 'Undo',
        run: () => void saveRef.current(before, true),
      })
    },
    failed: (error) => {
      const say = sayRef.current
      const name = storeRef.current.computers.find((computer) => computer.id === computerId)?.name ?? computerId
      const reason = error instanceof Error ? error.message : String(error)
      showError(settingsSaveError(name, error, say) ?? `${say('Could not save')}: ${say(reason)}`, { again: true })
    },
  }))

  const computerIdRef = useRef(computerId)
  computerIdRef.current = computerId
  const load = () => {
    const mine = ++generation.current
    void hostRef
      .current('settings.app.snapshot')
      .then((snapshot) => {
        if (mine !== generation.current) return
        saver.loaded(snapshot)
        // Kept for when this host is offline and a page is set to it.
        const current = storeRef.current
        current.setDraft(
          LAST_KNOWN_KEY,
          rememberLastKnown(current.drafts[LAST_KNOWN_KEY], computerId, snapshot.settings, Date.now()),
        )
      })
      .catch((error) => {
        if (mine !== generation.current) return
        setState({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      })
  }
  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    if (!enabled) return
    generation.current++
    if (!online) {
      saverRef.current?.reset()
      setState({ status: 'offline' })
      return
    }
    const previous = lastReady.current?.host === computerId ? lastReady.current.snapshot : null
    if (previous) {
      // Reconnecting to the same host keeps its rendered settings visible while refreshing in the background.
      saverRef.current?.loaded(previous)
    } else {
      saverRef.current?.reset()
      setState({ status: 'loading' })
    }
    loadRef.current()
  }, [computerId, online, enabled])
  // The store re-reads preferences whenever the computer's settings change, so that is our cue to refresh too.
  const changed = store.appPreferences[computerId]
  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else if (enabled && online) loadRef.current()
  }, [changed, online, enabled])

  // Every other connected host's settings, for where a setting differs and for the changes that go there too.
  const [others, setOthers] = useState<Record<string, SettingsSnapshot>>({})
  const othersRef = useRef(others)
  othersRef.current = others
  const linked =
    !enabled || only
      ? []
      : store.computers.filter((computer) => computer.id !== computerId && computer.status === 'online')
  const linkedKey = linked.map((computer) => `${computer.id}:${copyOf(store.appPreferences[computer.id])}`).join(',')
  const callRef = useRef(call)
  callRef.current = call
  useEffect(() => {
    if (!enabled) return
    let active = true
    for (const { id } of linked)
      void callRef
        .current(id, 'settings.app.snapshot')
        .then((snapshot) => {
          if (active) setOthers((current) => ({ ...current, [id]: snapshot as SettingsSnapshot }))
        })
        .catch(() => {})
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads again when the linked hosts or their settings change
  }, [computerId, linkedKey, enabled])

  const [writes, setWrites] = useState<Record<string, RowWrite>>({})
  // A row's outcome belongs to the page it was made on; its Retry would write to whichever host is shown now.
  useEffect(() => setWrites({}), [computerId, only])
  // A page set to one offline host: what it last reported here, and the changes held for it on top.
  const storedKnown = store.drafts[LAST_KNOWN_KEY]
  const storedQueue = store.drafts[SETTING_QUEUE_KEY]
  const known = useMemo(
    () => (only && !online ? parseLastKnown<SharedSetting[]>(storedKnown)[computerId] : undefined),
    [only, online, storedKnown, computerId],
  )
  const held = useMemo(() => (known ? queuedFor(storedQueue, computerId) : []), [known, storedQueue, computerId])
  const offlineSettings = useMemo(
    () =>
      known?.value.map((setting) => {
        const change = held.find((write) => write.path === setting.path)
        return change ? { ...setting, value: change.value } : setting
      }),
    [known, held],
  )
  const knownRef = useRef(known)
  knownRef.current = known
  const hosts = (): ScopeHost[] =>
    scopeHosts(
      storeRef.current.computers,
      {
        ...Object.fromEntries(Object.entries(othersRef.current).map(([id, snapshot]) => [id, snapshot.settings])),
        // An offline host is planned against what it last reported, so a change put back to that holds nothing.
        [computerId]: knownRef.current?.value ?? saver.settings(),
      },
      (id) => storeRef.current.mayUse?.(id, 'settings') ?? true,
    )

  /** Saves on one other host: its values show at once and go back if that host refuses them. */
  const patchOn = async (id: string, values: Values) => {
    const before = othersRef.current[id]
    if (!before) throw new Error('This host’s settings were closed before the change was saved.')
    const edits = values.flatMap(([path, value]) => {
      const field = before.settings.find((setting) => setting.path === path)
      return field ? [buildEdit(field, value)] : []
    })
    if (!edits.length) return
    setOthers((current) => ({
      ...current,
      [id]: values.reduce((snapshot, [path, value]) => applyValue(snapshot, path, value), before),
    }))
    try {
      const next = (await callRef.current(id, 'settings.app.patch', edits)) as SettingsSnapshot
      setOthers((current) => ({ ...current, [id]: next }))
    } catch (error) {
      setOthers((current) => ({ ...current, [id]: before }))
      throw error
    }
  }

  /** Saves a change everywhere it belongs, and keeps how that went for the rows it touched. */
  const save = async (changed: Values, undoing = false) => {
    if (!changed.length) return
    const values = withPairedSettings(changed)
    const all = hosts()
    const plan = planScopedWrites(values, all, computerId, Date.now(), only ? computerId : undefined)
    const failed: string[] = []
    const jobs = plan.writes.map(async (write) => {
      const paths = new Set(write.edits.map((edit) => edit.path))
      const mine = values.filter(([path]) => paths.has(path))
      try {
        if (write.host === computerId) {
          if (!(await saver.save(mine, undoing))) failed.push(write.host)
        } else await patchOn(write.host, mine)
      } catch {
        failed.push(write.host)
      }
    })
    if (knownRef.current) {
      // Held for the offline host the page is set to; a setting put back to what it last reported holds nothing.
      const current = storeRef.current
      const back = values
        .map(([path]) => path)
        .filter((path) => !plan.queued.some((write) => write.host === computerId && write.path === path))
      current.setDraft(
        SETTING_QUEUE_KEY,
        discardWrites(queueWrites(current.drafts[SETTING_QUEUE_KEY], plan.queued), computerId, back),
      )
      return
    }
    if (plan.queued.length) {
      const current = storeRef.current
      current.setDraft(SETTING_QUEUE_KEY, queueWrites(current.drafts[SETTING_QUEUE_KEY], plan.queued))
    }
    await Promise.all(jobs)
    // A change only this host takes needs no line: the toast already says it was saved.
    if (plan.hosts.length < 2 && !failed.length && !plan.queued.length) return
    const write: RowWrite = { plan, hosts: all, failed, values }
    setWrites((current) => ({ ...current, ...Object.fromEntries(values.map(([path]) => [path, write])) }))
  }
  const saveRef = useRef(save)
  saveRef.current = save

  /** Saves several settings as one change; they show at once and snap back together where a host refuses. */
  const setAll = (values: Values) => void save(values)
  const set = (path: string, value: unknown) => setAll([[path, value]])
  /** Gives one host its own value, as an override or to bring it in line with the others. */
  const setOn = (id: string, changed: Values) => {
    const values = withPairedSettings(changed)
    void (id === computerId ? saver.save(values) : patchOn(id, values)).catch((error: unknown) =>
      showError(
        settingsSaveError(
          storeRef.current.computers.find((computer) => computer.id === id)?.name ?? id,
          error,
          sayRef.current,
        ) ?? (error instanceof Error ? error.message : String(error)),
      ),
    )
  }
  return {
    state: offlineSettings
      ? ({ status: 'ready', settings: offlineSettings, marks: [] } satisfies HostSettingsState)
      : state,
    read: offlineSettings
      ? (path: string) => offlineSettings.find((setting) => setting.path === path)?.value
      : saver.read,
    /** The page's host is offline and shows what it last reported here, at this time. */
    lastKnown: known ? { at: known.at } : undefined,
    /** The change held for a setting until the page's offline host connects. */
    held: (path: string) => held.find((write) => write.path === path),
    /** Drops the changes held for these settings; the offline host keeps what it has. */
    discard: (paths: readonly string[]) => {
      const current = storeRef.current
      current.setDraft(SETTING_QUEUE_KEY, discardWrites(current.drafts[SETTING_QUEUE_KEY], computerId, paths))
    },
    set,
    setAll,
    setOn,
    reload: load,
    computerId,
    /** The page was set to this one host: no other host's value is compared or written. */
    only,
    /** The hosts as the scope rules see them, each with the settings it last reported. */
    hosts,
    /** Where hosts stand on one setting, preferring this page's host's value as the shared one. */
    spread: (path: string) =>
      settingSpread(path, only ? hosts().filter((entry) => entry.id === computerId) : hosts(), computerId),
    /** How the last change to a row went across hosts, while it is worth saying. */
    write: (path: string): RowWrite | undefined => {
      const last = writes[path]
      // What waited for an offline host has applied or been discarded: there is nothing left to say or retry.
      const stale =
        !!last?.plan.queued.length &&
        !last.failed.length &&
        !last.plan.queued.some((write) => hasQueuedWrites(storedQueue, write.host))
      return stale ? undefined : last
    },
    /** Tries a row's last change again on the hosts that did not take it. */
    retry: (path: string) => {
      const last = writes[path]
      if (last) void save(last.values)
    },
  }
}
