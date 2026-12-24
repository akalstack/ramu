// What the phone's Free up space shows and removes: only the items safe to remove, grouped by what removing them does,
// from the host's last figures while newer ones are measured. No React Native in here, so it is unit tested.
import {
  groupByUndo,
  keepOrder,
  preselected,
  selectedBytes,
  type StorageItem,
  type StorageSnapshot,
} from '@ramu/shared/storage'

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

/**
 * The safe items of a measurement (never work that is not committed or pushed), the bytes they free together and the
 * groups the sheet lists them in, plus how many removable items are left for the desktop to ask about.
 */
export function safeToFree(items: readonly StorageItem[], order: readonly string[] = []) {
  const ids = preselected(items)
  const chosen = new Set(ids)
  const safe = items.filter((item) => chosen.has(item.id))
  return {
    ids,
    bytes: selectedBytes(items, ids),
    groups: groupByUndo(safe).map((group) => ({ ...group, items: keepOrder(order, group.items) })),
    asking: items.filter((item) => item.removable && !chosen.has(item.id)).length,
  }
}
