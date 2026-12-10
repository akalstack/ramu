// Clear chat on the phone. No React Native in here, so it is unit tested.
import { currentToast, dismissToast, showError, showToast } from './toast'

/** How long Undo is offered before a chat's conversation is deleted on its host. */
export const CLEAR_UNDO_MS = 5000

/**
 * Says the chat is cleared with Undo, and only asks the host to clear it once Undo has not been taken: the host deletes
 * the conversation for good, so nothing is sent before the person had their chance to take it back. `words` are
 * already translated.
 */
export function clearAfterUndo(
  clear: () => Promise<unknown>,
  words: { cleared: string; undo: string; failed: string },
  wait = CLEAR_UNDO_MS,
): void {
  let undone = false
  showToast(words.cleared, {
    label: words.undo,
    run: () => {
      undone = true
      clearTimeout(timer)
    },
  })
  const toast = currentToast()?.id
  const timer = setTimeout(() => {
    if (undone) return
    // The toast outlives the wait; its Undo would no longer bring anything back.
    dismissToast(toast)
    clear().catch((error: unknown) =>
      showError(`${words.failed}: ${error instanceof Error ? error.message : String(error)}`, { again: true }),
    )
  }, wait)
}
