import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { RepositoryBinding } from '@ramu/shared/types'
import { parentFolder } from '@ramu/shared/workspace/explorer'
import { HOST_FILES_REPO } from '@ramu/shared/workspace/fileLinks'
import { createImageLoader, folderImages, imagesAround, keepPlace } from '@ramu/shared/workspace/folderImages'
import { scratchpadThreadOf } from '@ramu/shared/workspace/scratchpad'
import { mediaTypeOfName } from '@ramu/shared/mediaFile'
import { readFileBytes } from '../documents/fileBytes'
import { useViewOnly } from '../composer/useViewOnly'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { createFolderRefresh } from '../sidebar/explorer/folderRefresh'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'

/**
 * The pictures of the folder `path` is in, in the order its tree in Files lists them. The listing is the tree's own
 * query, so one it has read is used at once, and it is read again for each picture shown and when the folder changes.
 */
export function useFolderImages(taskId: string, binding: RepositoryBinding, path: string, enabled: boolean): string[] {
  const host = useHost()
  const viewOnly = useViewOnly()
  const { on } = useHostRuntime()
  const { repoId, cwd } = binding
  const folder = parentFolder(path)
  const call = queryInvokerFor(host.id)
  const scratchpad = scratchpadThreadOf(repoId, taskId)
  const source = <T>(key: readonly unknown[], read: () => Promise<T>, files: (data: T) => string[]) => ({
    queryKey: key,
    queryFn: read as () => Promise<unknown>,
    select: files as (data: unknown) => string[],
  })
  const listing = scratchpad
    ? source(
        ipcQueryKeyOn(host.id, 'scratchpad.list', scratchpad),
        () => call('scratchpad.list', scratchpad),
        (data) => data.files.map((file) => file.path),
      )
    : repoId === HOST_FILES_REPO
      ? source(
          ipcQueryKeyOn(host.id, 'files.browse', taskId, repoId, folder),
          () => call('files.browse', taskId, repoId, folder),
          (data) => data.entries.filter((entry) => entry.kind !== 'dir').map((entry) => entry.path),
        )
      : source(
          ipcQueryKeyOn(host.id, 'files.list', taskId, repoId, folder),
          () => call('files.list', taskId, repoId, folder),
          (data) => data.filter((entry) => entry.kind !== 'dir').map((entry) => entry.path),
        )
  const reads = enabled && !viewOnly
  const { data, refetch } = useQuery({ ...listing, enabled: reads })
  // Nothing announces changes outside the thread's folders, so a step is also when the folder is read again.
  const stepped = useRef(path)
  useEffect(() => {
    if (stepped.current === path) return
    stepped.current = path
    if (reads) void refetch()
  }, [path, reads, refetch])
  useEffect(() => {
    if (!reads) return
    const refresh = createFolderRefresh(() => void refetch())
    const off = on('fs:changed', (change) => {
      if (change.cwd === cwd && parentFolder(change.path) === folder) refresh.changed(folder)
    })
    return () => {
      off()
      refresh.stop()
    }
  }, [on, cwd, folder, reads, refetch])

  const last = useRef<string[]>([])
  const images = data ? keepPlace(last.current, folderImages(data, path), path) : []
  last.current = images
  return images
}

type Media = { mimeType: string; size: number; url: string }

/** A picture is held as text, with the ones a step away, and drawn far larger than its file; past this it is slow to move. */
const MAX_PICTURE_BYTES = 50 * 1024 * 1024

/** Read in parts: a large picture in one answer is more than the connection to another host takes. */
async function readPicture(host: string, taskId: string, repoId: string, path: string, signal: AbortSignal) {
  const call = queryInvokerFor(host)
  const bytes = await readFileBytes((offset) => call('files.chunk', taskId, repoId, path, offset), {
    signal,
    limit: MAX_PICTURE_BYTES,
    whole: () => call('files.media', taskId, repoId, path),
  })
  const mimeType = mediaTypeOfName(path) ?? ''
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error ?? new Error('This image could not be displayed.'))
    reader.readAsDataURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeType }))
  })
  return { mimeType, size: bytes.length, url }
}

/**
 * The file a media tab shows, with the pictures a step away already read, and never more than those: each is held as
 * text several times a screen's size.
 */
export function useMedia(taskId: string, binding: RepositoryBinding, path: string, images: string[]) {
  const { id: host } = useHost()
  const { on } = useHostRuntime()
  const { repoId, cwd } = binding
  const source = JSON.stringify([host, taskId, repoId, cwd])
  const create = () => {
    const listeners = new Set<() => void>()
    const notify = () => listeners.forEach((listener) => listener())
    return {
      source,
      notify,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
      loader: createImageLoader<Media>((file, signal) => readPicture(host, taskId, repoId, file, signal), notify),
    }
  }
  const [held, setHeld] = useState(create)
  if (held.source !== source) setHeld(create)
  const { loader, notify, subscribe } = held
  const wanted = imagesAround(images, path)
  const key = wanted.join('\0')
  useEffect(() => {
    loader.want(key.split('\0'))
    notify()
  }, [loader, notify, key])
  useEffect(() => () => loader.dispose(), [loader])
  useEffect(
    () =>
      on('fs:changed', (change) => {
        if (change.cwd === cwd) loader.refresh(change.path)
      }),
    [on, cwd, loader],
  )
  // Read as a store: the React Compiler would otherwise keep the first answer for a path.
  const loaded = useSyncExternalStore(subscribe, () => loader.get(path))
  return {
    media: loaded && 'value' in loaded ? loaded.value : null,
    problem: loaded && 'error' in loaded ? loaded.error : null,
    retry: () => loader.retry(path),
  }
}
