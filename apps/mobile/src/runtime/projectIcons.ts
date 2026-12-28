import { useEffect, useSyncExternalStore } from 'react'
import type { ProjectIconInfo } from '@ramu/shared/projectIcon'
import { useStore } from './store'

type Store = ReturnType<typeof useStore>

/** How long a host's icon list is trusted, so an icon added or changed in a folder shows within a minute. */
const FRESH_MS = 60_000
/** A host that could not answer is asked again only this rarely. */
const RETRY_MS = 5 * 60_000

const infos = new Map<string, { at: number; data: Record<string, ProjectIconInfo>; loading?: Promise<void> }>()
// An image per host, project and key: the key changes with the image, so one read lasts until it does.
const images = new Map<string, string | null>()
const loadingImages = new Set<string>()
// The image each project's tile last drew per host, so a chat opened on another host starts from its icon, and an icon
// being read again keeps the old one instead of falling back to the monogram.
const lastShown = new Map<string, string>()
// Images already drawn once; a tile mounting with one shows it at once instead of waiting for `onLoad`.
const painted = new Set<string>()
const PAINTED_LIMIT = 300
const listeners = new Set<() => void>()
let version = 0
const changed = () => {
  version++
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const isPainted = (src: string) => painted.has(src)

export function markPainted(src: string) {
  if (painted.has(src)) return
  painted.add(src)
  if (painted.size > PAINTED_LIMIT) painted.delete(painted.values().next().value!)
}

/** A project's id on its host: the phone's own ids are `computer:id`. */
export const hostProjectId = (computerId: string, id: string) =>
  id.startsWith(`${computerId}:`) ? id.slice(computerId.length + 1) : id

/** Reads a host's icon list again: after a change here, or when the host says its projects changed. */
export function loadProjectIcons(store: Store, computerId: string, force = false): Promise<void> {
  const held = infos.get(computerId)
  if (held?.loading) return held.loading
  if (!force && held && Date.now() - held.at < FRESH_MS) return Promise.resolve()
  const loading = store.invoke(computerId, 'projects.icons').then(
    (data) => {
      infos.set(computerId, { at: Date.now(), data })
      changed()
    },
    () => {
      infos.set(computerId, { at: Date.now() - FRESH_MS + RETRY_MS, data: held?.data ?? {} })
    },
  )
  infos.set(computerId, { at: held?.at ?? 0, data: held?.data ?? {}, loading })
  return loading
}

function loadImage(store: Store, computerId: string, projectId: string, key: string) {
  const id = `${computerId}\n${projectId}\n${key}`
  if (images.has(id) || loadingImages.has(id)) return
  loadingImages.add(id)
  void store
    .invoke(computerId, 'projects.icon', projectId)
    .then(
      (image) => {
        // A changed icon takes the place of the one before it.
        for (const old of images.keys()) if (old.startsWith(`${computerId}\n${projectId}\n`)) images.delete(old)
        images.set(id, image?.key === key ? image.src : null)
      },
      () => images.set(id, null),
    )
    .finally(() => {
      loadingImages.delete(id)
      changed()
    })
}

/**
 * A project's icon on the phone: its image as a `data:` URL, or null for its monogram. An `.ico` shows the monogram,
 * which the phone cannot draw.
 */
export function useProjectIcon(computerId: string, id: string): { src: string | null; info?: ProjectIconInfo } {
  const store = useStore()
  const projectId = hostProjectId(computerId, id)
  useSyncExternalStore(subscribe, () => version)
  const online = store.isOnline(computerId)
  useEffect(() => {
    if (!online) return
    void loadProjectIcons(store, computerId)
    return store.subscribe(computerId, (...[channel, payload]) => {
      // A thread's own row changing never changes a project's icon.
      if (channel === 'background:connection' || (channel === 'workspace:changed' && payload?.scope !== 'threads'))
        void loadProjectIcons(store, computerId, true)
    })
  }, [store, computerId, online])
  const info = infos.get(computerId)?.data[projectId]
  const key =
    info && (info.source === 'custom' || info.source === 'detected') && info.mime !== 'image/x-icon' ? info.key : ''
  useEffect(() => {
    if (key && online) loadImage(store, computerId, projectId, key)
  }, [store, computerId, projectId, key, online])
  const slot = `${computerId}\n${projectId}`
  const fresh = key ? (images.get(`${slot}\n${key}`) ?? null) : null
  // The host's list not read yet, or the image still on its way: the last one drawn stays. A project the host says has
  // no image shows its monogram.
  const src = !infos.has(computerId) || (key && !fresh) ? (lastShown.get(slot) ?? null) : fresh
  if (infos.has(computerId) && !(key && !fresh)) {
    if (src) lastShown.set(slot, src)
    else lastShown.delete(slot)
  }
  return { src, info }
}
