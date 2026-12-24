import { useEffect, useReducer, useRef, useState } from 'react'
import type { DirEntry } from '@ramu/shared/types'
import { fileProblemView } from '@ramu/shared/systemErrors'
import { parentFolder, sortEntries } from '@ramu/shared/workspace/explorer'
import { HOST_FILES_REPO } from '@ramu/shared/workspace/fileLinks'
import { createImageLoader, folderImages, imagesAround, keepPlace } from '@ramu/shared/workspace/folderImages'
import { scratchpadThreadOf } from '@ramu/shared/workspace/scratchpad'
import { useSay } from '../i18n'
import { keepDataUrl, keepDownload, keepMedia } from './mediaKeep'
import { openMedia } from './mediaSource'
import { useLatestStore, useStore } from './store'

/** Bursts of changes are listed once. */
const SETTLE_MS = 300
/** A folder is listed in pages; more than these is more than anyone swipes through. */
const PAGES = 10
let copies = 0

/**
 * The pictures of the folder `path` is in, in the order the Explorer (or the scratchpad and host folder screens) lists
 * them. Only the one on screen and its neighbours are brought to this phone, as files, so large ones stay out of memory.
 */
export function useFolderPictures({
  computerId,
  taskId,
  repoId,
  cwd,
  path,
}: {
  computerId: string
  taskId: string
  repoId: string
  /** The folder the repository is checked out in, or undefined while this is not a picture to show. */
  cwd: string | undefined
  path: string
}) {
  const say = useSay()
  const store = useStore()
  const latest = useLatestStore()
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  const enabled = cwd !== undefined
  const online = store.isOnline(computerId)
  const folder = parentFolder(path)
  const owner = JSON.stringify([computerId, taskId, repoId, folder])
  const [listing, setListing] = useState<{ owner: string; files: string[] } | null>(null)
  const [changes, relist] = useReducer((count: number) => count + 1, 0)
  // Nothing announces changes outside the thread's folders, so a step there is also when the folder is listed again.
  const stepped = repoId === HOST_FILES_REPO ? path : ''

  useEffect(() => {
    if (!enabled || !online) return
    let alive = true
    const invoke = latest().invoke
    const list = async () => {
      const scratchpad = scratchpadThreadOf(repoId, taskId)
      if (scratchpad) return (await invoke(computerId, 'scratchpad.list', scratchpad)).files.map((file) => file.path)
      const entries: DirEntry[] = []
      let cursor: string | undefined
      for (let page = 0; page < PAGES && (page === 0 || cursor); page++) {
        const next = cursor
          ? await invoke(computerId, 'files.browse', taskId, repoId, folder, cursor)
          : await invoke(computerId, 'files.browse', taskId, repoId, folder)
        entries.push(...next.entries)
        cursor = next.nextCursor
      }
      // The host folder screen shows the host's own order; the Explorer sorts what it lists.
      return (repoId === HOST_FILES_REPO ? entries : sortEntries(entries))
        .filter((entry) => entry.kind !== 'dir')
        .map((entry) => entry.path)
    }
    // A listing that fails leaves the one before it, and the picture on screen still shows.
    list().then(
      (files) => alive && setListing({ owner, files }),
      () => {},
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lists again for another folder, a change or a reconnect
  }, [owner, enabled, online, changes, stepped])

  const source = JSON.stringify([computerId, taskId, repoId, cwd])
  const create = () => ({
    source,
    loader: createImageLoader<string>(async (file, signal) => {
      const current = latest()
      const host = current.computers.find((entry) => entry.id === computerId)
      if (!host) throw new Error('This host is not available.')
      const name = file.slice(file.lastIndexOf('/') + 1)
      // Its own name for each copy: two of them are fetched at once, and a changed file must not reuse an old one.
      const stamp = `${Date.now().toString(36)}-${++copies}`
      const opened = await openMedia(
        {
          invoke: (method, ...args) =>
            (current.invoke as (id: string, method: string, ...args: unknown[]) => Promise<unknown>)(
              computerId,
              method,
              ...args,
            ),
          address: host.address,
          sealed: !!host.sealKey,
          keep: (read) => keepMedia({ name, key: stamp, read, signal }),
          keepDataUrl: (url) => keepDataUrl(`${stamp}-${name}`, url),
          keepDownload: (url) => keepDownload(`${stamp}-${name}`, url),
        },
        { from: 'file', taskId, repoId, path: file, name },
        { copy: true },
      )
      return opened.uri
    }, redraw),
  })
  const [held, setHeld] = useState(create)
  if (held.source !== source) setHeld(create)
  const { loader } = held

  const last = useRef<string[]>([])
  const found =
    enabled && listing?.owner === owner ? keepPlace(last.current, folderImages(listing.files, path), path) : []
  // A picture the listing does not hold (past its first pages, say) stands alone.
  const files = found.includes(path) ? found : [path]
  last.current = files
  const wanted = enabled ? imagesAround(files, path) : []
  const key = wanted.join('\0')
  useEffect(() => {
    loader.want(key ? key.split('\0') : [])
    redraw()
  }, [loader, key])
  useEffect(() => () => loader.dispose(), [loader])
  // What could not be read while the host was away is read once it is back.
  useEffect(() => {
    if (!online) return
    for (const file of key.split('\0')) {
      const loaded = loader.get(file)
      if (loaded && 'error' in loaded) loader.retry(file)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on coming back; a failure met online waits for Retry
  }, [online])
  useEffect(() => {
    if (!enabled) return
    const current = latest()
    const unwatch = current.watch(computerId, ['fs:changed'])
    let timer: ReturnType<typeof setTimeout> | undefined
    const changed = new Set<string>()
    const off = current.subscribe(computerId, (channel, payload) => {
      if (channel === 'fs:changed') {
        if (payload.cwd !== cwd || parentFolder(payload.path) !== folder) return
        changed.add(payload.path)
      } else if (channel !== 'background:connection') return
      clearTimeout(timer)
      timer = setTimeout(() => {
        for (const file of changed) loader.refresh(file)
        changed.clear()
        relist()
      }, SETTLE_MS)
    })
    return () => {
      clearTimeout(timer)
      off()
      unwatch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the folder and checkout
  }, [computerId, cwd, folder, loader])

  const hostName = store.computers.find((host) => host.id === computerId)?.name ?? say('this host')
  return {
    index: files.indexOf(path),
    paths: files,
    images: files.map((file) => {
      const loaded = loader.get(file)
      const problem = loaded && 'error' in loaded ? fileProblemView(loaded.error, { hostName }) : null
      return {
        key: file,
        alt: file.slice(file.lastIndexOf('/') + 1),
        uri: loaded && 'value' in loaded ? loaded.value : null,
        ...(problem ? { failed: say(problem.title, problem.values) } : {}),
      }
    }),
    retry: () => loader.retry(path),
  }
}
