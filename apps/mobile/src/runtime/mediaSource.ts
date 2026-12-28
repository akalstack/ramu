import { mediaTypeOfName } from '@ramu/shared/mediaFile'
import { playableMedia } from '@ramu/shared/playableMedia'
import type { MediaChunk } from '@ramu/shared/types'
import { HOST_FILES_REPO } from '@ramu/shared/workspace/fileLinks'
import { unknownCall } from './mediaCopy'

/** A file the person opens: one sent in a thread, or one in a folder of a project or on the host. */
export type MediaRequest =
  | { from: 'attachment'; id: string; name: string; mimeType: string }
  | { from: 'file'; taskId: string; repoId: string; path: string; name: string }

/** The file a copy on this phone is of. `fixed`: its bytes never change (one sent in a thread), so a copy stays good. */
export interface CopyOf {
  id: string
  fixed: boolean
}

/** What a viewer opens: an address a player may stream from, or the phone's own copy. */
export interface MediaSource {
  uri: string
  streamed: boolean
}

/** The host calls, and the phone's storage, one open needs. */
export interface MediaDeps {
  /** The host's id: two hosts may name different files the same. */
  computerId: string
  invoke(method: string, ...args: unknown[]): Promise<unknown>
  /** The host's address, for the single-file address a player streams from. */
  address: string
  /** The connection is sealed to the host's key (PR #76): nothing about it may travel in a way that is not. */
  sealed: boolean
  keep(read: (offset: number) => Promise<MediaChunk>, copyOf: CopyOf): Promise<string>
  keepDataUrl(dataUrl: string, copyOf: CopyOf): Promise<string>
  keepDownload(url: string, copyOf: CopyOf): Promise<string>
}

function copyOf(computerId: string, request: MediaRequest): CopyOf {
  if (request.from === 'attachment') return { id: JSON.stringify([computerId, 'attachment', request.id]), fixed: true }
  // A file outside the thread's folders is the same one whichever thread links to it.
  const scope = request.repoId === HOST_FILES_REPO ? '' : request.taskId
  return { id: JSON.stringify([computerId, 'file', scope, request.repoId, request.path]), fixed: false }
}

/**
 * Where a file is opened from. A video or audio file, sent in a thread or in a folder, streams from the host's
 * single-file address while the connection is not sealed, so playback starts at once and scrubbing asks only for the bytes it needs. On a
 * sealed connection (or when that address is not given) the file is copied part by part through the connection
 * itself, which seals the bytes with everything else; the phone then plays its own copy, which scrubs freely.
 * Anything else, and a share or save of any of them, is copied that way (`copy`). A host that has not been updated to the part-by-part
 * calls still opens files it could before: a file in a folder as a `data:` address, an attachment by its address
 * unless the connection is sealed, where it says to update the host instead of sending the file in the clear.
 */
export async function openMedia(
  deps: MediaDeps,
  request: MediaRequest,
  { copy = false }: { copy?: boolean } = {},
): Promise<MediaSource> {
  const of = copyOf(deps.computerId, request)
  if (request.from === 'attachment') {
    if (!copy && playableMedia(request.mimeType) && !deps.sealed) {
      const streamed = await deps.invoke('attachments.stream', request.id).then(
        (answer) => `${deps.address.replace(/\/+$/, '')}${(answer as { path: string }).path}`,
        () => null,
      )
      if (streamed) return { uri: streamed, streamed: true }
    }
    try {
      return {
        uri: await deps.keep(
          (offset) => deps.invoke('attachments.chunk', request.id, offset) as Promise<MediaChunk>,
          of,
        ),
        streamed: false,
      }
    } catch (error) {
      if (!unknownCall(error)) throw error
      if (deps.sealed)
        throw new Error('Update Ramu on the host to open this file over its encrypted connection.', { cause: error })
      const { path } = (await deps.invoke('attachments.download', request.id)) as { path: string }
      return { uri: await deps.keepDownload(`${deps.address.replace(/\/+$/, '')}${path}`, of), streamed: false }
    }
  }
  const mimeType = mediaTypeOfName(request.path)
  if (!copy && mimeType && playableMedia(mimeType) && !deps.sealed) {
    const streamed = await deps.invoke('files.stream', request.taskId, request.repoId, request.path).then(
      (answer) => `${deps.address.replace(/\/+$/, '')}${(answer as { path: string }).path}`,
      () => null,
    )
    if (streamed) return { uri: streamed, streamed: true }
  }
  try {
    return {
      uri: await deps.keep(
        (offset) =>
          deps.invoke('files.chunk', request.taskId, request.repoId, request.path, offset) as Promise<MediaChunk>,
        of,
      ),
      streamed: false,
    }
  } catch (error) {
    if (!unknownCall(error)) throw error
    const { url } = (await deps.invoke('files.media', request.taskId, request.repoId, request.path)) as { url: string }
    return { uri: await deps.keepDataUrl(url, of), streamed: false }
  }
}
