// The address a player on this computer uses for a file on another host (`mediaResponse` answers it).
import { playableMedia } from '@ramu/shared/playableMedia'

export const MEDIA_SCHEME = 'ramu-media'

/** The host and attachment a `ramu-media://attachment/<host>/<id>?type=<mime>` address names, or null. */
export function parseMediaUrl(address: string): { hostId: string; id: string; mimeType: string } | null {
  const url = URL.canParse(address) ? new URL(address) : null
  const [, hostId, id, ...rest] = url?.pathname.split('/') ?? []
  const mimeType = url?.searchParams.get('type') ?? ''
  if (url?.protocol !== `${MEDIA_SCHEME}:` || !hostId || !id || rest.length) return null
  // It is only ever something to play, never a page or a script.
  if (!playableMedia(mimeType) || !/^[\w.+-]+\/[\w.+-]+$/.test(mimeType)) return null
  return { hostId: decodeURIComponent(hostId), id, mimeType }
}
