/** How long a device that watches a page may be silent before it counts as gone. */
export const VIEWER_GRACE_MS = 15_000
/** A timer this much later than it was due says the service itself was held up, not that the device was silent. */
const LATE_MS = 2_000

/**
 * Whether the devices watching pages are still there. Only silence counts: not a request still being answered, and not
 * a stretch the service itself could not run in, whose waiting requests come after the timer.
 */
export class ViewerPresence {
  private readonly devices = new Map<string, { open: number; timer?: NodeJS.Timeout }>()

  constructor(private readonly left: (device: string) => void) {}

  /** The device asked for something; the returned call says it was answered. */
  asks(device: string): () => void {
    const entry = this.devices.get(device) ?? { open: 0 }
    this.devices.set(device, entry)
    clearTimeout(entry.timer)
    entry.timer = undefined
    entry.open++
    let answered = false
    return () => {
      if (answered) return
      answered = true
      entry.open--
      if (!entry.open && this.devices.get(device) === entry) this.wait(device, entry)
    }
  }

  /** The device asked for something that is answered at once. */
  seen(device: string): void {
    this.asks(device)()
  }

  forget(device: string): void {
    clearTimeout(this.devices.get(device)?.timer)
    this.devices.delete(device)
  }

  clear(): void {
    for (const device of [...this.devices.keys()]) this.forget(device)
  }

  private wait(device: string, entry: { open: number; timer?: NodeJS.Timeout }) {
    const due = Date.now() + VIEWER_GRACE_MS
    entry.timer = setTimeout(() => {
      if (Date.now() - due > LATE_MS) return this.wait(device, entry)
      this.devices.delete(device)
      this.left(device)
    }, VIEWER_GRACE_MS)
    entry.timer.unref?.()
  }
}
