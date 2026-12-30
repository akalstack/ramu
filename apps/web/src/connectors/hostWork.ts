import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { notifyError } from '../chat/Notifications'
import { errorText } from '../lib/errors'
import { useHostConnection } from '../workspace/HostProvider'

/** How long work may take before the page says it still waits for the host. */
export const STILL_WAITING_MS = 15_000

/**
 * For a view that may be closed while its host still works. `open` says whether it is still on screen, so an end that
 * comes later never closes or fills another view, and `failedLater` tells a failure nothing on screen would show.
 */
export function useLeavable() {
  const shown = useRef(false)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  const { name } = useHostConnection()
  const host = useRef(name)
  host.current = name
  return useMemo(
    () => ({
      open: () => shown.current,
      /** True when the view was closed, and the failure told with the host it happened on. */
      failedLater: (reason: unknown) => {
        if (shown.current) return false
        notifyError(errorText(reason), host.current)
        return true
      },
    }),
    [],
  )
}

interface Job {
  late: boolean
  timer: ReturnType<typeof setTimeout>
}

/**
 * What a page has its host doing, by the item it is for, so one item's work never holds up another's. Work asked for
 * twice runs once. `letGo` stops waiting for work that never says how it ended: its end then changes nothing here.
 */
export function useHostWork() {
  const { failedLater } = useLeavable()
  const jobs = useRef(new Map<string, Job>())
  const [running, setRunning] = useState<Record<string, { late: boolean }>>({})
  const publish = useCallback(
    () => setRunning(Object.fromEntries([...jobs.current].map(([key, { late }]) => [key, { late }]))),
    [],
  )
  useEffect(() => {
    const all = jobs.current
    return () => all.forEach(({ timer }) => clearTimeout(timer))
  }, [])
  const watch = useCallback(
    (job: Job) => {
      clearTimeout(job.timer)
      job.late = false
      job.timer = setTimeout(() => {
        job.late = true
        publish()
      }, STILL_WAITING_MS)
    },
    [publish],
  )
  const run = useCallback(
    async (key: string, work: () => Promise<unknown>, failed: (reason: unknown) => unknown) => {
      if (jobs.current.has(key)) return
      const job = { late: false } as Job
      jobs.current.set(key, job)
      watch(job)
      publish()
      const current = () => jobs.current.get(key) === job
      try {
        await work()
      } catch (reason) {
        if (current() && !failedLater(reason)) await failed(reason)
      } finally {
        clearTimeout(job.timer)
        if (current()) {
          jobs.current.delete(key)
          publish()
        }
      }
    },
    [failedLater, publish, watch],
  )
  const letGo = useCallback(
    (key: string) => {
      clearTimeout(jobs.current.get(key)?.timer)
      jobs.current.delete(key)
      publish()
    },
    [publish],
  )
  /** The host says it is still at it: waits as long again. */
  const waitOn = useCallback(
    (key: string) => {
      const job = jobs.current.get(key)
      if (job) watch(job)
      publish()
    },
    [publish, watch],
  )
  return useMemo(() => ({ running, run, letGo, waitOn }), [running, run, letGo, waitOn])
}
