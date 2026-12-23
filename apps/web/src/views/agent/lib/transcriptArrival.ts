/**
 * Tracks arrivals by durable sequence so streaming, folding and pagination cannot replay them. While the view is
 * settling (loading, hidden, or catching up on what it missed) whatever it holds counts as already there: only what
 * arrives after that makes an entrance.
 */
export function transcriptArrivals() {
  let settled = false
  let baseline = 0
  const seen = new Set<number>()
  return {
    sync(sequences: Iterable<number>, settling: boolean) {
      settled = !settling
      if (settled) return
      for (const seq of sequences) baseline = Math.max(baseline, seq)
    },
    /** Whether this row arrived in front of the reader, without using up its one entrance. */
    fresh(seq: number | undefined) {
      return settled && seq !== undefined && seq > baseline
    },
    claim(seq: number | undefined) {
      if (!settled || seq === undefined || seq <= baseline || seen.has(seq)) return false
      seen.add(seq)
      return true
    },
  }
}
