import { useSay } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { hostsWhereDifferent, type SettingsSnapshot } from '@ramu/shared/settingsCompatibility'
import { useStore } from './store'
import { showError, showToast } from './toast'
import { looseInvoke, patchSettings, type SettingsHost } from './settingsModel'

/** A linked host where a setting differs; `locked` when this phone may only view that host, so Match skips it. */
export interface DifferentHost {
  id: string
  name: string
  locked: boolean
}

/** Tells apart each copy of a host's preferences the store holds; a new copy means its settings changed. */
const copies = new WeakMap<object, number>()
let copyCount = 0
const copyOf = (preferences: object | undefined) => {
  if (!preferences) return 0
  if (!copies.has(preferences)) copies.set(preferences, ++copyCount)
  return copies.get(preferences)!
}

/**
 * The phone's other online hosts' settings, compared with the host a settings page edits, as the desktop compares them:
 * a row whose value differs on a linked host says where, and `match` gives those hosts this host's value, with Undo.
 */
export function useLinkedSettings(computerId: string) {
  const store = useStore()
  const say = useSay()
  const linked = store.computers.filter((computer) => computer.id !== computerId && computer.status === 'online')
  const [snapshots, setSnapshots] = useState<Record<string, SettingsSnapshot>>({})
  const call = looseInvoke(store.invoke)
  const hostOf = (id: string) => ((method: string, ...args: unknown[]) => call(id, method, ...args)) as SettingsHost
  const hostOfRef = useRef(hostOf)
  hostOfRef.current = hostOf
  // The store re-reads a host's preferences whenever its settings change, so that is the cue to compare again.
  const key = linked.map((computer) => `${computer.id}:${copyOf(store.appPreferences[computer.id])}`).join(',')
  useEffect(() => {
    let active = true
    for (const { id } of linked)
      void hostOfRef
        .current(id)('settings.app.snapshot')
        .then((snapshot) => {
          if (active) setSnapshots((current) => ({ ...current, [id]: snapshot }))
        })
        .catch(() => {})
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads again when the linked hosts or their settings change
  }, [computerId, key])
  const entries = linked.flatMap((computer) => {
    const snapshot = snapshots[computer.id]
    return snapshot ? [{ id: computer.id, name: computer.name, snapshot, locked: computer.access === 'viewer' }] : []
  })
  /** The linked hosts where `path` has a value other than `value`. */
  const differing = (path: string, value: unknown): DifferentHost[] =>
    hostsWhereDifferent(path, value, entries).map(({ id, name, locked }) => ({ id, name, locked }))
  /**
   * Gives each linked host where these settings differ, and that this phone may change, the values given; once saved, a
   * toast offers Undo, which puts every host back.
   */
  const match = (values: readonly (readonly [path: string, value: unknown])[], from: string) => {
    const targets = entries.filter(
      (entry) => !entry.locked && values.some(([path, value]) => hostsWhereDifferent(path, value, [entry]).length),
    )
    void Promise.all(
      targets.map(async (entry) => {
        const before = values.map(
          ([path]) => [path, entry.snapshot.settings.find((setting) => setting.path === path)?.value] as const,
        )
        const host = hostOfRef.current(entry.id)
        const next = await patchSettings(host, entry.snapshot, values)
        setSnapshots((current) => ({ ...current, [entry.id]: next }))
        return { host, next, before, id: entry.id }
      }),
    ).then(
      (done) =>
        showToast(say('Matched {0} on every host', { 0: from }), {
          label: 'Undo',
          run: () =>
            void Promise.all(
              done.map(async ({ host, next, before, id }) => {
                const restored = await patchSettings(host, next, before)
                setSnapshots((current) => ({ ...current, [id]: restored }))
              }),
            ).catch((error: unknown) => showError(error instanceof Error ? error.message : String(error))),
        }),
      (error: unknown) => showError(error instanceof Error ? error.message : String(error)),
    )
  }
  return { differing, match }
}
