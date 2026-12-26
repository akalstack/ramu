// What the phone's Free up space reads. No React Native in here, so it is unit tested.
import type { StorageSnapshot } from '@ramu/shared/storage'

/** How often the sheet asks whether the host's new measurement is done. */
const MEASURING_POLL_MS = 3000

/** Figures the sheet can show at once: measured, by a host that checks each item again before removing it. */
export const showable = (snapshot: StorageSnapshot | null | undefined) =>
  snapshot?.checksOnFree && snapshot.measuredAt ? snapshot : null

/**
 * Reads the host's figures for the sheet: the last ones at once, then again until the measurement under way is done.
 * A host that never measured, or an older one that removes without checking again, is measured first. `held` says
 * figures are already on screen, so a read that fails is tried again. Returns how to stop.
 */
export function watchStorage(
  call: (method: 'storage.snapshot' | 'storage.measure') => Promise<StorageSnapshot>,
  held: boolean,
  show: (snapshot: StorageSnapshot) => void,
  fail: (reason: unknown) => void,
): () => void {
  let live = true
  let shown = held
  let timer: ReturnType<typeof setTimeout> | undefined
  const read = async () => {
    try {
      let snapshot = await call('storage.snapshot')
      if (live && !showable(snapshot)) snapshot = await call('storage.measure')
      if (!live) return
      shown = true
      show(snapshot)
      if (snapshot.checksOnFree && snapshot.measuring) timer = setTimeout(() => void read(), MEASURING_POLL_MS)
    } catch (reason) {
      if (!live) return
      fail(reason)
      if (shown) timer = setTimeout(() => void read(), MEASURING_POLL_MS)
    }
  }
  void read()
  return () => {
    live = false
    clearTimeout(timer)
  }
}
