/**
 * Runs layout reads together and then their writes together. A window that measures one box, writes to it, then
 * measures the next, lays itself out again for every box: with a long transcript's scroll areas mounting at once that
 * was hundreds of milliseconds when a thread opened.
 *
 * A read returns its write. `soon` flushes before the next paint (in a microtask, so it still runs after every layout
 * effect of the commit that queued it); otherwise the flush waits for the next frame.
 */
export type LayoutRead = () => () => void

export function layoutBatch(
  frame: (run: () => void) => unknown = (run) => requestAnimationFrame(run),
  microtask: (run: () => void) => void = queueMicrotask,
) {
  const due = new Set<LayoutRead>()
  let framed = false
  let micro = false
  const flush = () => {
    const reads = [...due]
    due.clear()
    const writes = reads.map((read) => read())
    for (const write of writes) write()
  }
  return {
    queue(read: LayoutRead, soon = false) {
      due.add(read)
      if (soon && !micro) {
        micro = true
        microtask(() => {
          micro = false
          flush()
        })
      } else if (!soon && !framed) {
        framed = true
        frame(() => {
          framed = false
          flush()
        })
      }
    },
    cancel(read: LayoutRead) {
      due.delete(read)
    },
  }
}
