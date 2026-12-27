// The address a player on this computer uses for a file on another host (`mediaResponse` answers it).
import { mediaTypeOfName } from '@ramu/shared/mediaFile'
import { playableMedia } from '@ramu/shared/playableMedia'

export const MEDIA_SCHEME = 'ramu-media'

/** It is only ever something to play, never a page or a script. */
const plays = (mimeType: string) => playableMedia(mimeType) && /^[\w.+-]+\/[\w.+-]+$/.test(mimeType)

/** The host and attachment a `ramu-media://attachment/<host>/<id>?type=<mime>` address names, or null. */
export function parseMediaUrl(address: string): { hostId: string; id: string; mimeType: string } | null {
  const url = URL.canParse(address) ? new URL(address) : null
  const [, hostId, id, ...rest] = url?.pathname.split('/') ?? []
  const mimeType = url?.searchParams.get('type') ?? ''
  if (url?.protocol !== `${MEDIA_SCHEME}:` || !hostId || !id || rest.length) return null
  if (!plays(mimeType)) return null
  return { hostId: decodeURIComponent(hostId), id, mimeType }
}

/** The file of a thread's folders a `folderFileUrl` address names, or null. Its type is read from its own name. */
export function parseFolderFileUrl(
  address: string,
): { hostId: string; taskId: string; repoId: string; path: string; mimeType: string } | null {
  const url = URL.canParse(address) ? new URL(address) : null
  if (url?.protocol !== `${MEDIA_SCHEME}:` || url.host !== 'file') return null
  const [hostId, taskId, repoId, path] = ['host', 'thread', 'folder', 'path'].map((name) => url.searchParams.get(name))
  const mimeType = path ? mediaTypeOfName(path) : null
  if (!hostId || !taskId || !repoId || !path || !mimeType || !plays(mimeType)) return null
  return { hostId, taskId, repoId, path, mimeType }
}
