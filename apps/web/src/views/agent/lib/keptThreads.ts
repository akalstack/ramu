import { storeForHost } from '../../../hostStorage'
import { keepsOfflineCopy } from '../../../workspace/offlineCopy'
import { createTranscriptKeeper } from './keptTranscripts'

/** Another host's recent threads on disk, so they open while it is unreachable and after a restart. */
export const keptThreads = createTranscriptKeeper((host) => (keepsOfflineCopy(host) ? storeForHost(host) : null))
globalThis.addEventListener?.('pagehide', () => keptThreads.flushAll())
globalThis.document?.addEventListener('visibilitychange', () => {
  if (document.hidden) keptThreads.flushAll()
})
