import { useSyncExternalStore } from 'react'
import type { HostDownload } from '@ramu/shared/hostDownload'
import { invoke, ramu } from '../ipc'

/** This computer's downloads from other hosts, one copy for every tab and notice that shows them. */
let downloads: HostDownload[] = []
let off: (() => void) | null = null
let reading = false
let again = false
const listeners = new Set<() => void>()

async function read() {
  if (reading) return void (again = true)
  reading = true
  try {
    do {
      again = false
      downloads = await invoke('hostDownloads.list')
      listeners.forEach((listener) => listener())
    } while (again)
  } catch {
    // A browser page has no downloads of its own to follow.
  } finally {
    reading = false
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!off) {
    off = ramu.on('host-downloads:changed', () => void read())
    void read()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size) return
    off?.()
    off = null
  }
}
export const useHostDownloads = () => useSyncExternalStore(subscribe, () => downloads)

/** Files whose tab shows their own download, so no notice repeats it. */
const shown = new Map<string, number>()
const keyOf = (file: Pick<HostDownload, 'hostId' | 'taskId' | 'repoId' | 'path'>) =>
  JSON.stringify([file.hostId, file.taskId, file.repoId, file.path])
export const shownInTab = (file: HostDownload) => shown.has(keyOf(file))
export function showInTab(file: Pick<HostDownload, 'hostId' | 'taskId' | 'repoId' | 'path'>) {
  const key = keyOf(file)
  const count = (by: number) => {
    const next = (shown.get(key) ?? 0) + by
    if (next > 0) shown.set(key, next)
    else shown.delete(key)
    listeners.forEach((listener) => listener())
  }
  count(1)
  return () => count(-1)
}
