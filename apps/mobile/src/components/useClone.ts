import { useEffect, useRef, useState } from 'react'
import { repeat } from '@ramu/shared/repeat'
import { cloneFallbackNotice, type CloneStep } from '@ramu/shared/workspace/hostFolders'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showToast } from '../runtime/toast'

/** One clone at a time on the host, with its progress as Git reports it and a way to cancel it. */
export function useClone(computerId: string) {
  const store = useStore()
  const say = useSay()
  // The URL being cloned and its progress; the id the host knows the clone by, to read progress and cancel it.
  const [running, setRunning] = useState<string | null>(null)
  const [progress, setProgress] = useState<CloneStep | null>(null)
  const active = useRef<string | null>(null)
  useEffect(() => () => void (active.current = null), [])
  const run = async (parent: string, name: string, url: string) => {
    const id = `clone-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    active.current = id
    setRunning(url)
    setProgress(null)
    const stop = repeat(
      () =>
        store
          .invoke(computerId, 'folders.cloneProgress', id)
          .then((next) => active.current === id && setProgress(next && { phase: next.phase, percent: next.percent })),
      800,
    )
    try {
      const path = await store.invoke(computerId, 'folders.clone', parent, name, url, id)
      // A clone that worked only over the other transport says so once, so the remote it set is no surprise.
      void store.invoke(computerId, 'folders.cloneProgress', id).then(
        (outcome) => {
          const notice = cloneFallbackNotice(outcome)
          if (notice) showToast(say(notice))
        },
        () => {},
      )
      return path
    } finally {
      stop()
      if (active.current === id) {
        active.current = null
        setRunning(null)
        setProgress(null)
      }
    }
  }
  const cancel = () => {
    const id = active.current
    if (id) void store.invoke(computerId, 'folders.cancelClone', id).catch(() => {})
  }
  return { running, progress, run, cancel }
}
