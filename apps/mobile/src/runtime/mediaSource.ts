import { playableMedia } from '@ramu/shared/playableMedia'
import type { MediaChunk } from '@ramu/shared/types'
import { unknownCall } from './mediaCopy'

/** A file the person opens: one sent in a thread, or one in a folder of a project or on the host. */
export type MediaRequest =
  | { from: 'attachment'; id: string; name: string; mimeType: string }
  | { from: 'file'; taskId: string; repoId: string; path: string; name: string }

/** What a viewer opens: an address a player may stream from, or the phone's own copy. */
export interface MediaSource {
  uri: string
  streamed: boolean
}

/** The host calls, and the phone's storage, one open needs. */
export interface MediaDeps {
  invoke(method: string, ...args: unknown[]): Promise<unknown>
  /** The host's address, for the single-file address a player streams from. */
  address: string
  /** The connection is sealed to the host's key (PR #76): nothing about it may travel in a way that is not. */
  sealed: boolean
  keep(read: (offset: number) => Promise<MediaChunk>, key: string | undefined): Promise<string>
  keepDataUrl(dataUrl: string): Promise<string>
  keepDownload(url: string): Promise<string>
}

/**
 * Where a file is opened from. A video or audio file sent in a thread streams from the host's single-file address
 * while the connection is not sealed, so playback starts at once and scrubbing asks only for the bytes it needs. On a
 * sealed connection (or when that address is not given) the file is copied part by part through the connection
 * itself, which seals the bytes with everything else; the phone then plays its own copy, which scrubs freely.
 * Anything else, every file in a folder, and a share or save of any of them, is copied that way (`copy`). A host that has not been updated to the part-by-part
 * calls still opens files it could before: a file in a folder as a `data:` address, an attachment by its address
 * unless the connection is sealed, where it says to update the host instead of sending the file in the clear.
 */
export async function openMedia(
  deps: MediaDeps,
  request: MediaRequest,
  { copy = false }: { copy?: boolean } = {},
): Promise<MediaSource> {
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
          request.id,
        ),
        streamed: false,
      }
    } catch (error) {
      if (!unknownCall(error)) throw error
      if (deps.sealed)
        throw new Error('Update Ramu on the host to open this file over its encrypted connection.', { cause: error })
      const { path } = (await deps.invoke('attachments.download', request.id)) as { path: string }
      return { uri: await deps.keepDownload(`${deps.address.replace(/\/+$/, '')}${path}`), streamed: false }
    }
  }
  try {
    return {
      uri: await deps.keep(
        (offset) =>
          deps.invoke('files.chunk', request.taskId, request.repoId, request.path, offset) as Promise<MediaChunk>,
        undefined,
      ),
      streamed: false,
    }
  } catch (error) {
    if (!unknownCall(error)) throw error
    const { url } = (await deps.invoke('files.media', request.taskId, request.repoId, request.path)) as { url: string }
    return { uri: await deps.keepDataUrl(url), streamed: false }
  }
}
