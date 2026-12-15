import { useEffect, useRef } from 'react'
import type { SettingEdit, SettingsSnapshot } from '@ramu/shared/settingsCompatibility'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showToast } from '../runtime/toast'
import { catalogEntryFor } from '@ramu/shared/settingsCatalog'
import { refusalNotice } from '@ramu/shared/settingScopes'
import { looseInvoke } from '../runtime/settingsModel'
import { SETTING_QUEUE_KEY, flushQueuedWrites, hasQueuedWrites, withoutWrites } from '../runtime/settingScopeWrites'

/**
 * Settings changes this phone held for a host that was offline, applied once that host is connected again against what
 * it reports then. A change the host refuses is dropped and said.
 */
export function SettingQueue() {
  const store = useStore()
  const say = useSay()
  const storeRef = useRef(store)
  storeRef.current = store
  const flushing = useRef(new Set<string>())
  const stored = store.drafts[SETTING_QUEUE_KEY]
  const online = store.computers
    .filter((computer) => computer.status === 'online' && hasQueuedWrites(stored, computer.id))
    .map((computer) => computer.id)
    .join(',')
  useEffect(() => {
    for (const id of online ? online.split(',') : []) {
      if (flushing.current.has(id)) continue
      flushing.current.add(id)
      const call = looseInvoke(storeRef.current.invoke)
      void flushQueuedWrites(storeRef.current.drafts[SETTING_QUEUE_KEY], id, {
        snapshot: () => call(id, 'settings.app.snapshot') as Promise<SettingsSnapshot>,
        patch: (edits: SettingEdit[]) => call(id, 'settings.app.patch', edits) as Promise<SettingsSnapshot>,
      })
        .then((done) => {
          if (!done) return
          const current = storeRef.current
          current.setDraft(SETTING_QUEUE_KEY, withoutWrites(current.drafts[SETTING_QUEUE_KEY], done.taken))
          const name = current.computers.find((computer) => computer.id === id)?.name ?? id
          // A held change that replaced a value someone set on the host meanwhile says so, in place of the plain line.
          const title = done.conflicts.length === 1 ? catalogEntryFor(done.conflicts[0]!.path)?.title : undefined
          if (done.refused.length) showToast(refusalNotice(name, done.refused, say))
          else if (title)
            showToast(
              say('{1} was changed on {0} while it was offline; your change replaced it.', { 0: name, 1: say(title) }),
            )
          else if (done.conflicts.length)
            showToast(
              say('{1} settings were changed on {0} while it was offline; your changes replaced them.', {
                0: name,
                1: done.conflicts.length,
              }),
            )
          else if (done.applied) showToast(say('Settings changed while {0} was offline are applied', { 0: name }))
        })
        .catch(() => {})
        .finally(() => flushing.current.delete(id))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when a host with held changes comes online
  }, [online])
  return null
}
