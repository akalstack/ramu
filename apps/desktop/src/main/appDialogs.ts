/** Just the options this needs from Electron's message box; the rest pass through. */
interface Cancellable {
  signal?: AbortSignal
}

/**
 * The app's open message boxes, closed as the app quits. A quit asked from outside the window (the Dock, AppleScript
 * `quit`, SIGTERM from a script or the system) would otherwise wait behind a question nobody is there to answer. A box
 * closed this way answers with its cancel button.
 */
export class AppDialogs {
  private readonly open = new Set<AbortController>()
  private quitting = false

  async show<O extends Cancellable, R>(ask: (options: O) => Promise<R>, options: O, whenQuitting: R): Promise<R> {
    if (this.quitting) return whenQuitting
    const controller = new AbortController()
    this.open.add(controller)
    try {
      return await ask({ ...options, signal: controller.signal })
    } finally {
      this.open.delete(controller)
    }
  }

  /** Closes every open box, and answers any asked from here on with its cancel button. */
  closeAll() {
    this.quitting = true
    for (const controller of this.open) controller.abort()
    this.open.clear()
  }
}
