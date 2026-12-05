import { useSay } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { Alert } from 'react-native'
import type { AgentSettingMark, SettingsSnapshot, SharedSetting } from '@ramu/shared/settingsCompatibility'
import { useStore } from './store'
import { showToast } from './toast'
import { catalogEntryFor } from '@ramu/shared/settingsCatalog'
import { applyValue, looseInvoke, patchSettings, type SettingsHost } from './settingsModel'

export type HostSettingsState =
  | { status: 'offline' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** `marks`: rows an agent changed that the person has not changed since. */
  | { status: 'ready'; settings: SharedSetting[]; marks: AgentSettingMark[] }

/**
 * The shared preferences of one computer, edited live: each change shows at once, is saved in order against what the
 * computer last confirmed, and snaps back with an alert if the computer refuses it.
 */
export function useHostSettings(computerId: string) {
  const store = useStore()
  const say = useSay()
  const online = store.computers.find((computer) => computer.id === computerId)?.status === 'online'
  const [state, setState] = useState<HostSettingsState>({ status: online ? 'loading' : 'offline' })
  const confirmed = useRef<SettingsSnapshot | null>(null)
  const shown = useRef<SettingsSnapshot | null>(null)
  const pending = useRef(0)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const generation = useRef(0)
  const call = looseInvoke(store.invoke)
  const host = ((method: string, ...args: unknown[]) => call(computerId, method, ...args)) as SettingsHost
  const hostRef = useRef(host)
  hostRef.current = host

  const show = (snapshot: SettingsSnapshot) => {
    shown.current = snapshot
    setState({ status: 'ready', settings: snapshot.settings, marks: snapshot.agentMarks ?? [] })
  }
  const load = () => {
    const mine = ++generation.current
    void hostRef
      .current('settings.app.snapshot')
      .then((snapshot) => {
        // A save in flight owns what is on screen; its own answer follows.
        if (mine !== generation.current || pending.current) return
        confirmed.current = snapshot
        show(snapshot)
      })
      .catch((error) => {
        if (mine !== generation.current) return
        setState({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      })
  }
  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    confirmed.current = shown.current = null
    generation.current++
    setState({ status: online ? 'loading' : 'offline' })
    if (online) loadRef.current()
  }, [computerId, online])
  // The store re-reads preferences whenever the computer's settings change, so that is our cue to refresh too.
  const changed = store.appPreferences[computerId]
  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else if (online) loadRef.current()
  }, [changed, online])

  const read = (path: string) => shown.current?.settings.find((setting) => setting.path === path)?.value
  /**
   * Saves several settings as one change; they show at once and snap back together if the computer refuses. Once saved,
   * a toast offers Undo, which saves what they were; Undo itself offers none.
   */
  const save = (values: readonly (readonly [path: string, value: unknown])[], undoing = false) => {
    if (!shown.current || !confirmed.current || !values.length) return
    const before = values.map(
      ([path]) => [path, confirmed.current?.settings.find((setting) => setting.path === path)?.value] as const,
    )
    pending.current++
    const optimistic = values.reduce((snapshot, [path, value]) => applyValue(snapshot, path, value), shown.current)
    // The person's own change replaces an agent's, so its mark goes with it.
    show({
      ...optimistic,
      agentMarks: optimistic.agentMarks?.filter((mark) => !values.some(([path]) => path === mark.path)),
    })
    queue.current = queue.current.then(async () => {
      try {
        const next = await patchSettings(hostRef.current, confirmed.current!, values)
        confirmed.current = next
        pending.current--
        if (!pending.current) show(next)
        if (!undoing) {
          const title = values.length === 1 ? catalogEntryFor(values[0]![0])?.title : undefined
          showToast(title ? say('{0} changed', { 0: say(title) }) : say('Settings changed'), {
            label: 'Undo',
            run: () => save(before, true),
          })
        }
      } catch (error) {
        pending.current--
        const was = (path: string) => confirmed.current?.settings.find((setting) => setting.path === path)?.value
        if (shown.current)
          show(values.reduce((snapshot, [path]) => applyValue(snapshot, path, was(path)), shown.current))
        Alert.alert(say('Could not save'), error instanceof Error ? error.message : String(error))
      }
    })
  }
  const setAll = (values: readonly (readonly [path: string, value: unknown])[]) => save(values)
  const set = (path: string, value: unknown) => setAll([[path, value]])
  return { state, read, set, setAll, reload: load, computerId }
}
